import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import {
  ContactPersonDto,
  RideContactDto,
  RidePostStatus,
} from '../types/ride';

/**
 * Shape of the raw SQL row returned when joining `ride_posts` with its author in `users`.
 * Uses snake_case to match PostgreSQL column names before mapping into camelCase `ContactPersonDto`.
 */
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
 *
 * US 11 (Task B6): Exclusive participant-only contact sharing.
 *
 * Middleware already ran before this handler (`server/src/routes/rides.ts`):
 *   1. `requireAuth` verified the Bearer JWT and attached `req.userId`.
 *   2. `requireApprovedMember` verified `:id` exists and the caller is an `'approved'` member.
 *
 * Access rules enforced here:
 *   - Post author (non-cancelled post)       -> 200 with author + ALL `'accepted'` responders (`[]` if none yet)
 *   - Accepted responder (non-cancelled)     -> 200 with author + ONLY themselves (never leaks other responders)
 *   - Bystander or `'cancelled'` responder   -> 403 Forbidden (even if the post itself is cancelled)
 *   - Author or accepted responder on cancelled post -> 409 Conflict
 *   - Missing post or post in another community      -> 404 Not Found
 */
export async function getRideContact(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // -------------------------------------------------------------------------
    // Step 1: Validate inputs (401 / 400)
    // -------------------------------------------------------------------------
    // Defensive check so TypeScript narrows `userId` to `number` (already set by `requireAuth`).
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    // Defensive check for `:id` (already validated by `requireApprovedMember`).
    const communityId = Number(req.params.id);
    if (!Number.isInteger(communityId) || communityId <= 0) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    // Validate `:postId` before querying PostgreSQL so non-numeric IDs return 400 instead of 500.
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      res.status(400).json({ error: 'Invalid ride post ID.' });
      return;
    }

    // -------------------------------------------------------------------------
    // Step 2: Fetch the ride post + its author, scoped to this community (404)
    // -------------------------------------------------------------------------
    // Filtering by BOTH `rp.id = $1` and `rp.community_id = $2` prevents cross-community access:
    // requesting a post that belongs to community B via community A's URL returns 404.
    // Only safe contact fields are selected (never `password_hash`).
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

    // Map snake_case DB columns into the shared camelCase ContactPersonDto (`phone` may be null).
    const author: ContactPersonDto = {
      id: post.author_id,
      fullName: post.author_full_name,
      email: post.author_email,
      phone: post.author_phone,
    };

    // -------------------------------------------------------------------------
    // Step 3A: Caller IS the post author
    // -------------------------------------------------------------------------
    // The author is always an authorized participant of their own post (never 403).
    if (post.author_id === userId) {
      // Cancelled posts cannot share contact details -> 409 Conflict.
      if (post.status === 'cancelled') {
        res.status(409).json({ error: 'This ride post has been cancelled.' });
        return;
      }

      // Fetch ALL currently `'accepted'` responders (oldest first).
      // Strictly filtering `rr.status = 'accepted'` excludes responders who previously cancelled.
      // Works for both `'open'` partially-claimed multi-seat offers and `'matched'` posts.
      // If nobody has responded yet, `respondersResult.rows` is `[]` (valid 200 empty state for UI).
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

    // -------------------------------------------------------------------------
    // Step 3B: Caller is NOT the post author
    // -------------------------------------------------------------------------
    // Query ONLY this caller's `'accepted'` response row.
    // Filtering by both `rr.responder_id = $2` and `rr.status = 'accepted'` enforces two rules at once:
    //   1. Bystanders and former (`'cancelled'`) responders match 0 rows -> 403 Forbidden.
    //   2. Accepted responders on multi-seat offers only receive themselves in `responders`,
    //      never leaking other passengers' phone numbers or emails.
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

    // Checked AFTER RBAC so bystanders always get 403 even on cancelled posts,
    // while accepted responders get 409 explaining the ride was cancelled.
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
    // -------------------------------------------------------------------------
    // Step 4: Forward unexpected DB/runtime errors to Express error handler
    // -------------------------------------------------------------------------
    next(err);
  }
}