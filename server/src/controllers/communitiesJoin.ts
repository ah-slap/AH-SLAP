import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { MembershipDto } from '../types/community';

/**
 * POST /api/communities/:id/join
 * Submits a 'pending' membership request for the logged-in user
 * and notifies all approved admins of that community.
 */
export async function requestJoinCommunity(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Validate :id is a positive integer
    const communityId = Number(req.params.id);
    if (!Number.isInteger(communityId) || communityId <= 0) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    // 2. Read logged-in userId attached by Pair B's requireAuth middleware
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    // 3. Verify the community exists
    const communityResult = await pool.query<{ id: number; name: string }>(
      'SELECT id, name FROM communities WHERE id = $1',
      [communityId]
    );
    if (communityResult.rows.length === 0) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    const communityName = communityResult.rows[0].name;

    // 4. Fetch the user's full name for the admin notification message
    const userResult = await pool.query<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [userId]
    );
    const fullName = userResult.rows[0]?.full_name ?? 'A user';

    // 5. Upsert the pending membership row (allows 'declined' users to re-apply)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const insertResult = await client.query<MembershipDto>(
        `INSERT INTO community_memberships (user_id, community_id, role, status)
         VALUES ($1, $2, 'member', 'pending')
         ON CONFLICT (user_id, community_id)
         DO UPDATE
           SET status = 'pending',
               updated_at = CURRENT_TIMESTAMP
         WHERE community_memberships.status = 'declined'
         RETURNING
           id,
           user_id AS "userId",
           community_id AS "communityId",
           role,
           status,
           created_at AS "createdAt",
           updated_at AS "updatedAt"`,
        [userId, communityId]
      );

      if (insertResult.rows.length === 0) {
        const existingResult = await client.query<{ status: string }>(
          'SELECT status FROM community_memberships WHERE user_id = $1 AND community_id = $2',
          [userId, communityId]
        ); // finding the line from the desire community 
        const existingStatus = existingResult.rows[0]?.status; // what is the status there
        await client.query('ROLLBACK');

        const errorMessage =
          existingStatus === 'approved'
            ? 'You are already a member of this community.'
            : 'You already have a pending request to join this community.';

        res.status(409).json({ error: errorMessage });
        return;
      }
      const newMembership = insertResult.rows[0];

      // 6. Notify all approved admins of this community
      const notificationMessage = `${fullName} requested to join ${communityName}`;
      await client.query(
        `INSERT INTO notifications (user_id, membership_id, type, message)
         SELECT
           cm.user_id,
           $1,
           'join_request',
           $2
         FROM community_memberships cm
         WHERE cm.community_id = $3
           AND cm.role = 'admin'
           AND cm.status = 'approved'`,
        [newMembership.id, notificationMessage, communityId]
      );

      // 7. Commit both queries together and return 201 Created
      await client.query('COMMIT');
      res.status(201).json(newMembership);
    } catch (err: unknown) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback error if connection was already closed
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
}