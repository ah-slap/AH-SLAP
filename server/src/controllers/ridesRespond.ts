import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import {
  RidePostStatus,
  RidePostType,
  RideResponseDto,
  RideResponseStatus,
} from '../types/ride';
import { createNotification } from '../services/notificationService';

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

interface ExistingResponseRow {
  id: number;
  status: RideResponseStatus;
}

interface UpdatedPostSummary {
  seatsAvailable: number;
  status: RidePostStatus;
}

// POST /api/communities/:id/rides/:postId/respond
export async function respondToRide(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const communityId = Number(req.params.id);
  const postId = Number(req.params.postId);
  if (!Number.isInteger(communityId) || communityId <= 0 || !Number.isInteger(postId) || postId <= 0) {
    res.status(400).json({ error: 'Invalid community or ride post id.' });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Lock the target ride post row to prevent concurrent overbooking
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

    // 2. Guardrails: self-respond (400), cancelled post (409), duplicate/declined/removed response (409), full/matched (409)
    if (post.author_id === req.userId) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'You cannot respond to your own ride post.' });
      return;
    }

    if (post.status === 'cancelled') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post has been cancelled.' });
      return;
    }

    const existingResponseResult = await client.query<ExistingResponseRow>(
      `SELECT id, status
       FROM ride_responses
       WHERE post_id = $1 AND responder_id = $2
       FOR UPDATE`,
      [postId, req.userId]
    );

    const existingStatus = existingResponseResult.rows[0]?.status;
    if (existingStatus === 'accepted') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'You have already responded to this ride post.' });
      return;
    }
    if (existingStatus === 'pending') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'You already have a pending request for this ride post.' });
      return;
    }
    if (existingStatus === 'declined' || existingStatus === 'removed') {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'Your request for this ride was declined or removed by the ride provider.',
      });
      return;
    }

    if (post.status !== 'open' || (post.post_type === 'offer' && post.seats_available <= 0)) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post is no longer available.' });
      return;
    }

    // 3. Ride offers require provider approval ('pending'); ride requests match immediately ('accepted')
    const nextResponseStatus: RideResponseStatus =
      post.post_type === 'offer' ? 'pending' : 'accepted';

    const responseResult = await client.query<RideResponseDto>(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (post_id, responder_id)
       DO UPDATE SET status = $3, created_at = CURRENT_TIMESTAMP
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [postId, req.userId, nextResponseStatus]
    );

    // 4. For ride requests, mark the post matched immediately.
    //    For ride offers, keep seats_available and status unchanged until the provider approves.
    let finalSeatsAvailable = post.seats_available;
    let finalPostStatus: RidePostStatus = post.status;

    if (post.post_type === 'request') {
      const updatedPostResult = await client.query<UpdatedPostSummary>(
        `UPDATE ride_posts
         SET status = 'matched'
         WHERE id = $1
         RETURNING seats_available AS "seatsAvailable", status`,
        [postId]
      );
      finalSeatsAvailable = updatedPostResult.rows[0].seatsAvailable;
      finalPostStatus = updatedPostResult.rows[0].status;
    }

    // 5. Notify the post author atomically inside the same transaction
    const responderResult = await client.query<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [req.userId]
    );
    const responderName = responderResult.rows[0]?.full_name ?? 'A community member';
    const message =
      post.post_type === 'offer'
        ? `${responderName} requested to join your ride from ${post.origin} to ${post.destination}.`
        : `${responderName} offered a ride for your request from ${post.origin} to ${post.destination}.`;

    await createNotification(client, {
      userId: post.author_id,
      membershipId: null,
      type: 'general',
      message,
    });

    await client.query('COMMIT');

    res.status(201).json({
      ...responseResult.rows[0],
      seatsAvailable: finalSeatsAvailable,
      postStatus: finalPostStatus,
    });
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

// DELETE /api/communities/:id/rides/:postId/respond
export async function cancelRideResponse(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const communityId = Number(req.params.id);
  const postId = Number(req.params.postId);
  if (!Number.isInteger(communityId) || communityId <= 0 || !Number.isInteger(postId) || postId <= 0) {
    res.status(400).json({ error: 'Invalid community or ride post id.' });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Lock the ride post row first (consistent lock order prevents deadlocks)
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

    if (post.status === 'cancelled') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post has been cancelled.' });
      return;
    }

    // 2. Find caller's active ('pending' or 'accepted') response and mark it 'cancelled'
    const existingResult = await client.query<ExistingResponseRow>(
      `SELECT id, status
       FROM ride_responses
       WHERE post_id = $1 AND responder_id = $2 AND status IN ('pending', 'accepted')
       FOR UPDATE`,
      [postId, req.userId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'No active response found for this ride post.' });
      return;
    }

    const cancelResult = await client.query<RideResponseDto>(
      `UPDATE ride_responses
       SET status = 'cancelled'
       WHERE id = $1
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [existing.id]
    );

    // 3. Only restore seat / reopen post if the cancelled response had already been 'accepted'
    let finalSeatsAvailable = post.seats_available;
    let finalPostStatus: RidePostStatus = post.status;

    if (existing.status === 'accepted') {
      const nextSeatsAvailable =
        post.post_type === 'offer'
          ? Math.min(post.seats_total, post.seats_available + 1)
          : post.seats_available;

      const updatedPostResult = await client.query<UpdatedPostSummary>(
        `UPDATE ride_posts
         SET seats_available = $1, status = 'open'
         WHERE id = $2
         RETURNING seats_available AS "seatsAvailable", status`,
        [nextSeatsAvailable, postId]
      );
      finalSeatsAvailable = updatedPostResult.rows[0].seatsAvailable;
      finalPostStatus = updatedPostResult.rows[0].status;
    }

    await client.query('COMMIT');

    res.status(200).json({
      ...cancelResult.rows[0],
      seatsAvailable: finalSeatsAvailable,
      postStatus: finalPostStatus,
    });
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
