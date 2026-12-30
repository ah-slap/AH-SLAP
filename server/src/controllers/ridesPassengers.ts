import { Response, NextFunction } from 'express';
import { PoolClient } from 'pg';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import {
  RidePassengerActionResult,
  RidePassengerDto,
  RidePassengersResponse,
  RidePostStatus,
  RidePostType,
  RideResponseDto,
  RideResponseStatus,
} from '../types/ride';
import { createNotification } from '../services/notificationService';
import { parsePositiveIntParam } from './ridesFeedSql';

interface LockedRidePostRow {
  id: number;
  community_id: number;
  author_id: number;
  post_type: RidePostType;
  origin: string;
  destination: string;
  seats_total: number;
  seats_available: number;
  status: RidePostStatus;
}

interface LockedResponseRow {
  id: number;
  post_id: number;
  responder_id: number;
  status: RideResponseStatus;
}

async function getPassengerCounts(
  client: PoolClient,
  postId: number
): Promise<{ pendingCount: number; acceptedCount: number }> {
  const countsResult = await client.query<{
    pendingCount: number;
    acceptedCount: number;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending')::int AS "pendingCount",
       COUNT(*) FILTER (WHERE status = 'accepted')::int AS "acceptedCount"
     FROM ride_responses
     WHERE post_id = $1`,
    [postId]
  );

  return {
    pendingCount: countsResult.rows[0]?.pendingCount ?? 0,
    acceptedCount: countsResult.rows[0]?.acceptedCount ?? 0,
  };
}

/**
 * GET /api/communities/:id/rides/:postId/passengers
 * Ride provider (post author) lists pending and accepted passengers for a ride.
 */
export async function listRidePassengers(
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

    const communityId = parsePositiveIntParam(req.params.id);
    const postId = parsePositiveIntParam(req.params.postId);
    if (communityId === null || postId === null) {
      res.status(400).json({ error: 'Invalid community or ride post ID.' });
      return;
    }

    const postResult = await pool.query<LockedRidePostRow>(
      `SELECT id, community_id, author_id, post_type, origin, destination, seats_total, seats_available, status
       FROM ride_posts
       WHERE id = $1 AND community_id = $2`,
      [postId, communityId]
    );

    const post = postResult.rows[0];
    if (!post) {
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    if (post.author_id !== userId) {
      res.status(403).json({ error: 'Only the ride provider can view passengers for this ride.' });
      return;
    }

    const passengersResult = await pool.query<RidePassengerDto>(
      `SELECT
         rr.id,
         rr.post_id AS "postId",
         rr.responder_id AS "responderId",
         u.full_name AS "fullName",
         rr.status,
         rr.created_at AS "createdAt"
       FROM ride_responses rr
       JOIN users u ON u.id = rr.responder_id
       WHERE rr.post_id = $1
         AND rr.status IN ('pending', 'accepted')
       ORDER BY
         CASE WHEN rr.status = 'pending' THEN 0 ELSE 1 END ASC,
         rr.created_at ASC`,
      [postId]
    );

    const responseBody: RidePassengersResponse = {
      postId: post.id,
      seatsTotal: post.seats_total,
      seatsAvailable: post.seats_available,
      postStatus: post.status,
      passengers: passengersResult.rows,
    };

    res.status(200).json(responseBody);
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/communities/:id/rides/:postId/passengers/:responseId
 * Body: { decision: 'approve' | 'decline' }
 * Ride provider approves or declines a pending passenger request.
 */
export async function decideRidePassenger(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.userId;
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const communityId = parsePositiveIntParam(req.params.id);
  const postId = parsePositiveIntParam(req.params.postId);
  const responseId = parsePositiveIntParam(req.params.responseId);
  if (communityId === null || postId === null || responseId === null) {
    res.status(400).json({ error: 'Invalid community, ride post, or passenger request ID.' });
    return;
  }

  const decision = (req.body as { decision?: unknown } | undefined)?.decision;
  if (decision !== 'approve' && decision !== 'decline') {
    res.status(400).json({ error: "decision must be either 'approve' or 'decline'." });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Lock ride post row first to serialize seat updates
    const postResult = await client.query<LockedRidePostRow>(
      `SELECT id, community_id, author_id, post_type, origin, destination, seats_total, seats_available, status
       FROM ride_posts
       WHERE id = $1 AND community_id = $2
       FOR UPDATE`,
      [postId, communityId]
    );

    const post = postResult.rows[0];
    if (!post) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    if (post.author_id !== userId) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Only the ride provider can manage passengers for this ride.' });
      return;
    }

    if (post.status === 'cancelled') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post has been cancelled.' });
      return;
    }

    // 2. Lock target passenger response row
    const targetResult = await client.query<LockedResponseRow>(
      `SELECT id, post_id, responder_id, status
       FROM ride_responses
       WHERE id = $1 AND post_id = $2
       FOR UPDATE`,
      [responseId, postId]
    );

    const target = targetResult.rows[0];
    if (!target) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Passenger request not found.' });
      return;
    }

    if (target.status !== 'pending') {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'Only pending passenger requests can be approved or declined.',
      });
      return;
    }

    let nextSeatsAvailable = post.seats_available;
    let nextPostStatus: RidePostStatus = post.status;
    let nextResponseStatus: RideResponseStatus;

    if (decision === 'approve') {
      if (post.post_type === 'offer' && post.seats_available <= 0) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'No seats available on this ride.' });
        return;
      }

      nextResponseStatus = 'accepted';
      nextSeatsAvailable =
        post.post_type === 'offer' ? post.seats_available - 1 : post.seats_available;
      nextPostStatus =
        post.post_type === 'request' || nextSeatsAvailable === 0 ? 'matched' : 'open';

      await client.query(
        `UPDATE ride_posts
         SET seats_available = $1, status = $2
         WHERE id = $3`,
        [nextSeatsAvailable, nextPostStatus, postId]
      );
    } else {
      nextResponseStatus = 'declined';
    }

    const updatedResponseResult = await client.query<RideResponseDto>(
      `UPDATE ride_responses
       SET status = $1
       WHERE id = $2
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [nextResponseStatus, responseId]
    );

    const notificationMessage =
      decision === 'approve'
        ? `Your request to join the ride from ${post.origin} to ${post.destination} was approved.`
        : `Your request to join the ride from ${post.origin} to ${post.destination} was declined.`;

    await createNotification(client, {
      userId: target.responder_id,
      membershipId: null,
      type: 'general',
      message: notificationMessage,
    });

    const counts = await getPassengerCounts(client, postId);

    await client.query('COMMIT');

    const payload: RidePassengerActionResult = {
      ...updatedResponseResult.rows[0],
      seatsAvailable: nextSeatsAvailable,
      postStatus: nextPostStatus,
      pendingCount: counts.pendingCount,
      acceptedCount: counts.acceptedCount,
    };

    res.status(200).json(payload);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error if connection was already closed
    }
    next(err);
  } finally {
    client.release();
  }
}

/**
 * DELETE /api/communities/:id/rides/:postId/passengers/:responseId
 * Ride provider removes an accepted passenger, restoring the seat and reopening the ride.
 */
export async function removeRidePassenger(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.userId;
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const communityId = parsePositiveIntParam(req.params.id);
  const postId = parsePositiveIntParam(req.params.postId);
  const responseId = parsePositiveIntParam(req.params.responseId);
  if (communityId === null || postId === null || responseId === null) {
    res.status(400).json({ error: 'Invalid community, ride post, or passenger ID.' });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Lock ride post row first
    const postResult = await client.query<LockedRidePostRow>(
      `SELECT id, community_id, author_id, post_type, origin, destination, seats_total, seats_available, status
       FROM ride_posts
       WHERE id = $1 AND community_id = $2
       FOR UPDATE`,
      [postId, communityId]
    );

    const post = postResult.rows[0];
    if (!post) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    if (post.author_id !== userId) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Only the ride provider can remove passengers from this ride.' });
      return;
    }

    if (post.status === 'cancelled') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post has been cancelled.' });
      return;
    }

    // 2. Lock target passenger response row
    const targetResult = await client.query<LockedResponseRow>(
      `SELECT id, post_id, responder_id, status
       FROM ride_responses
       WHERE id = $1 AND post_id = $2
       FOR UPDATE`,
      [responseId, postId]
    );

    const target = targetResult.rows[0];
    if (!target) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Passenger not found on this ride.' });
      return;
    }

    if (target.status !== 'accepted') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Only accepted passengers can be removed.' });
      return;
    }

    const updatedResponseResult = await client.query<RideResponseDto>(
      `UPDATE ride_responses
       SET status = 'removed'
       WHERE id = $1
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [responseId]
    );

    const nextSeatsAvailable =
      post.post_type === 'offer'
        ? Math.min(post.seats_total, post.seats_available + 1)
        : post.seats_available;

    await client.query(
      `UPDATE ride_posts
       SET seats_available = $1, status = 'open'
       WHERE id = $2`,
      [nextSeatsAvailable, postId]
    );

    await createNotification(client, {
      userId: target.responder_id,
      membershipId: null,
      type: 'general',
      message: `You were removed from the ride from ${post.origin} to ${post.destination}.`,
    });

    const counts = await getPassengerCounts(client, postId);

    await client.query('COMMIT');

    const payload: RidePassengerActionResult = {
      ...updatedResponseResult.rows[0],
      seatsAvailable: nextSeatsAvailable,
      postStatus: 'open',
      pendingCount: counts.pendingCount,
      acceptedCount: counts.acceptedCount,
    };

    res.status(200).json(payload);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error if connection was already closed
    }
    next(err);
  } finally {
    client.release();
  }
}
