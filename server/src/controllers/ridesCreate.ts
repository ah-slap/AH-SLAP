import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import {
  CreateRidePostRequest,
  RidePostDto,
  RidePostStatus,
  RidePostType,
} from '../types/ride';

interface RidePostRow {
  id: number;
  community_id: number;
  author_id: number;
  author_name: string;
  post_type: RidePostType;
  origin: string;
  destination: string;
  departure_time: Date | string;
  seats_total: number;
  seats_available: number;
  status: RidePostStatus;
  notes: string;
  created_at: Date | string;
}

function mapRowToRidePostDto(
  row: RidePostRow,
  currentUserId: number,
  hasResponded = false
): RidePostDto {
  return {
    id: row.id,
    communityId: row.community_id,
    authorId: row.author_id,
    authorName: row.author_name,
    postType: row.post_type,
    origin: row.origin,
    destination: row.destination,
    departureTime: new Date(row.departure_time).toISOString(),
    seatsTotal: row.seats_total,
    seatsAvailable: row.seats_available,
    status: row.status,
    notes: row.notes ?? '',
    createdAt: new Date(row.created_at).toISOString(),
    isAuthor: row.author_id === currentUserId,
    hasResponded,
    myResponseStatus: null,
    pendingCount: 0,
    acceptedCount: 0,
  };
}

/**
 * US 7 & US 8: Create a new ride request or ride offer inside an approved community.
 * Route: POST /api/communities/:id/rides
 */
export async function createCommunityRide(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const communityId = Number(req.params.id);
    if (!Number.isInteger(communityId) || communityId <= 0) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<CreateRidePostRequest>;

    if (body.postType !== 'request' && body.postType !== 'offer') {
      res.status(400).json({ error: "postType must be either 'request' or 'offer'." });
      return;
    }

    if (typeof body.origin !== 'string' || body.origin.trim().length === 0) {
      res.status(400).json({ error: 'origin is required.' });
      return;
    }
    const origin = body.origin.trim();
    if (origin.length > 255) {
      res.status(400).json({ error: 'origin must be at most 255 characters.' });
      return;
    }

    if (typeof body.destination !== 'string' || body.destination.trim().length === 0) {
      res.status(400).json({ error: 'destination is required.' });
      return;
    }
    const destination = body.destination.trim();
    if (destination.length > 255) {
      res.status(400).json({ error: 'destination must be at most 255 characters.' });
      return;
    }

    if (typeof body.departureTime !== 'string' || body.departureTime.trim().length === 0) {
      res.status(400).json({ error: 'departureTime is required.' });
      return;
    }
    const parsedDeparture = new Date(body.departureTime);
    if (Number.isNaN(parsedDeparture.getTime())) {
      res.status(400).json({ error: 'departureTime must be a valid ISO date-time string.' });
      return;
    }
    if (parsedDeparture.getTime() <= Date.now()) {
      res.status(400).json({ error: 'departureTime must be in the future.' });
      return;
    }

    let seatsTotal: number;
    if (body.postType === 'offer') {
      if (
        typeof body.seatsTotal !== 'number' ||
        !Number.isInteger(body.seatsTotal) ||
        body.seatsTotal < 1
      ) {
        res.status(400).json({ error: 'seatsTotal must be a positive integer for ride offers.' });
        return;
      }
      seatsTotal = body.seatsTotal;
    } else {
      if (body.seatsTotal === undefined || body.seatsTotal === null) {
        seatsTotal = 1;
      } else if (
        typeof body.seatsTotal !== 'number' ||
        !Number.isInteger(body.seatsTotal) ||
        body.seatsTotal < 1
      ) {
        res.status(400).json({ error: 'seatsTotal must be a positive integer.' });
        return;
      } else {
        seatsTotal = body.seatsTotal;
      }
    }

    let notes = '';
    if (body.notes !== undefined && body.notes !== null) {
      if (typeof body.notes !== 'string') {
        res.status(400).json({ error: 'notes must be a string.' });
        return;
      }
      notes = body.notes.trim();
    }

    const result = await pool.query<RidePostRow>(
      `WITH inserted AS (
         INSERT INTO ride_posts (
           community_id,
           author_id,
           post_type,
           origin,
           destination,
           departure_time,
           seats_total,
           seats_available,
           status,
           notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'open', $8)
         RETURNING
           id,
           community_id,
           author_id,
           post_type,
           origin,
           destination,
           departure_time,
           seats_total,
           seats_available,
           status,
           notes,
           created_at
       )
       SELECT
         i.id,
         i.community_id,
         i.author_id,
         u.full_name AS author_name,
         i.post_type,
         i.origin,
         i.destination,
         i.departure_time,
         i.seats_total,
         i.seats_available,
         i.status,
         i.notes,
         i.created_at
       FROM inserted i
       JOIN users u ON u.id = i.author_id`,
      [
        communityId,
        userId,
        body.postType,
        origin,
        destination,
        parsedDeparture.toISOString(),
        seatsTotal,
        notes,
      ]
    );

    res.status(201).json(mapRowToRidePostDto(result.rows[0], userId, false));
  } catch (err) {
    next(err);
  }
}

/**
 * US 7 & US 8: Cancel a ride post (author-only).
 * Route: PATCH /api/communities/:id/rides/:postId/cancel
 */
export async function cancelCommunityRide(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const communityId = Number(req.params.id);
    if (!Number.isInteger(communityId) || communityId <= 0) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      res.status(400).json({ error: 'Invalid ride post ID.' });
      return;
    }

    const existingResult = await pool.query<{
      id: number;
      author_id: number;
      status: RidePostStatus;
    }>(
      `SELECT id, author_id, status
       FROM ride_posts
       WHERE id = $1 AND community_id = $2`,
      [postId, communityId]
    );

    if (existingResult.rows.length === 0) {
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    const existing = existingResult.rows[0];
    if (existing.author_id !== userId) {
      res.status(403).json({ error: 'Only the author can cancel this ride post.' });
      return;
    }

    if (existing.status === 'cancelled') {
      res.status(409).json({ error: 'Ride post is already cancelled.' });
      return;
    }

    const updateResult = await pool.query<RidePostRow>(
      `WITH updated AS (
         UPDATE ride_posts
         SET status = 'cancelled'
         WHERE id = $1
           AND community_id = $2
           AND author_id = $3
           AND status <> 'cancelled'
         RETURNING
           id,
           community_id,
           author_id,
           post_type,
           origin,
           destination,
           departure_time,
           seats_total,
           seats_available,
           status,
           notes,
           created_at
       )
       SELECT
         up.id,
         up.community_id,
         up.author_id,
         u.full_name AS author_name,
         up.post_type,
         up.origin,
         up.destination,
         up.departure_time,
         up.seats_total,
         up.seats_available,
         up.status,
         up.notes,
         up.created_at
       FROM updated up
       JOIN users u ON u.id = up.author_id`,
      [postId, communityId, userId]
    );

    if (updateResult.rows.length === 0) {
      res.status(409).json({ error: 'Ride post is already cancelled.' });
      return;
    }

    res.status(200).json(mapRowToRidePostDto(updateResult.rows[0], userId, false));
  } catch (err) {
    next(err);
  }
}