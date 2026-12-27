import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { RidePostStatus, RidePostType, RideResponseDto } from '../types/ride';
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
  status: 'accepted' | 'cancelled';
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

    // 2. Guardrails: self-respond (400), cancelled post (409), duplicate response (409), full/matched (409)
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

    if (existingResponseResult.rows[0]?.status === 'accepted') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'You have already responded to this ride post.' });
      return;
    }

    if (post.status !== 'open' || (post.post_type === 'offer' && post.seats_available <= 0)) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This ride post is no longer available.' });
      return;
    }

    // 3. Insert new response or reactivate a previously cancelled row (UNIQUE (post_id, responder_id))
    const responseResult = await client.query<RideResponseDto>(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, 'accepted')
       ON CONFLICT (post_id, responder_id)
       DO UPDATE SET status = 'accepted', created_at = CURRENT_TIMESTAMP
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [postId, req.userId]
    );

    // 4. Update available seats (for offers) and post status
    const nextSeatsAvailable =
      post.post_type === 'offer' ? post.seats_available - 1 : post.seats_available;
    const nextStatus: RidePostStatus =
      post.post_type === 'request' || nextSeatsAvailable === 0 ? 'matched' : 'open';

    const updatedPostResult = await client.query<UpdatedPostSummary>(
      `UPDATE ride_posts
       SET seats_available = $1, status = $2
       WHERE id = $3
       RETURNING seats_available AS "seatsAvailable", status`,
      [nextSeatsAvailable, nextStatus, postId]
    );

    // 5. Notify the post author atomically inside the same transaction
    const responderResult = await client.query<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [req.userId]
    );
    const responderName = responderResult.rows[0]?.full_name ?? 'A community member';
    const message =
      post.post_type === 'offer'
        ? `${responderName} claimed a seat on your ride from ${post.origin} to ${post.destination}.`
        : `${responderName} offered a ride for your request from ${post.origin} to ${post.destination}.`;

    await createNotification(client, {
      userId: post.author_id,
      membershipId: null,
      type: 'general',
      message,
    });

    await client.query('COMMIT');

    const updatedPost = updatedPostResult.rows[0];
    res.status(201).json({
      ...responseResult.rows[0],
      seatsAvailable: updatedPost.seatsAvailable,
      postStatus: updatedPost.status,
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

    // 2. Mark the caller's active ('accepted') response as 'cancelled'
    const cancelResult = await client.query<RideResponseDto>(
      `UPDATE ride_responses
       SET status = 'cancelled'
       WHERE post_id = $1 AND responder_id = $2 AND status = 'accepted'
       RETURNING
         id,
         post_id AS "postId",
         responder_id AS "responderId",
         status,
         created_at AS "createdAt"`,
      [postId, req.userId]
    );

    if (cancelResult.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'No active response found for this ride post.' });
      return;
    }

    // 3. Restore seat (for offers, capped at seats_total) and reopen post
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

    await client.query('COMMIT');

    const updatedPost = updatedPostResult.rows[0];
    res.status(200).json({
      ...cancelResult.rows[0],
      seatsAvailable: updatedPost.seatsAvailable,
      postStatus: updatedPost.status,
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
