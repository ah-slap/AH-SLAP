import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import {
  ContactPersonDto,
  RideContactDto,
  RidePostStatus,
} from '../types/ride';

interface RidePostAuthorRow {
  post_id: number;
  status: RidePostStatus;
  author_id: number;
  author_full_name: string;
  author_email: string;
  author_phone: string | null;
}

/**
 * GET /api/communities/:id/rides/:postId/contact
 * US 11: Participant-only exclusive contact sharing.
 */
export async function getRideContact(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Step 1: Validate inputs (400 / 401)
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

    // Step 2: Fetch the ride post + its author scoped to this community (404)
    const postResult = await pool.query<RidePostAuthorRow>(
      `SELECT
         rp.id AS post_id,
         rp.status,
         u.id AS author_id,
         u.full_name AS author_full_name,
         u.email AS author_email,
         u.phone AS author_phone
       FROM ride_posts rp
       JOIN users u ON u.id = rp.author_id
       WHERE rp.id = $1 AND rp.community_id = $2`,
      [postId, communityId]
    );

    const post = postResult.rows[0];
    if (!post) {
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    const author: ContactPersonDto = {
      id: post.author_id,
      fullName: post.author_full_name,
      email: post.author_email,
      phone: post.author_phone,
    };

    // Step 3A: Caller IS the post author
    if (post.author_id === userId) {
      if (post.status === 'cancelled') {
        res.status(409).json({ error: 'This ride post has been cancelled.' });
        return;
      }

      const respondersResult = await pool.query<ContactPersonDto>(
        `SELECT
           u.id,
           u.full_name AS "fullName",
           u.email,
           u.phone
         FROM ride_responses rr
         JOIN users u ON u.id = rr.responder_id
         WHERE rr.post_id = $1
           AND rr.status = 'accepted'
         ORDER BY rr.created_at ASC`,
        [postId]
      );

      const responseBody: RideContactDto = {
        postId: post.post_id,
        author,
        responders: respondersResult.rows,
      };
      res.status(200).json(responseBody);
      return;
    }

    // Step 3B: Caller is NOT the author — verify they are an accepted responder
    const callerResponseResult = await pool.query<ContactPersonDto>(
      `SELECT
         u.id,
         u.full_name AS "fullName",
         u.email,
         u.phone
       FROM ride_responses rr
       JOIN users u ON u.id = rr.responder_id
       WHERE rr.post_id = $1
         AND rr.responder_id = $2
         AND rr.status = 'accepted'`,
      [postId, userId]
    );

    const callerContact = callerResponseResult.rows[0];
    if (!callerContact) {
      res.status(403).json({
        error: 'Access denied. Only matched participants can view contact details.',
      });
      return;
    }

    if (post.status === 'cancelled') {
      res.status(409).json({ error: 'This ride post has been cancelled.' });
      return;
    }

    const responseBody: RideContactDto = {
      postId: post.post_id,
      author,
      responders: [callerContact],
    };
    res.status(200).json(responseBody);
  } catch (err) {
    // Step 4: Forward unexpected DB/runtime errors to Express error handler
    next(err);
  }
}