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

    // 5. Insert the pending membership row
    let newMembership: MembershipDto;
    try {
      const insertResult = await pool.query<MembershipDto>(
        `INSERT INTO community_memberships (user_id, community_id, role, status)
         VALUES ($1, $2, 'member', 'pending')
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
      newMembership = insertResult.rows[0];
    } catch (err: unknown) {
      // Postgres error code '23505' = unique_violation (duplicate user_id + community_id)
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        res.status(409).json({
          error: 'You have already requested to join this community.',
        });
        return;
      }
      throw err;
    }

    // 6. Notify all approved admins of this community
    const notificationMessage = `${fullName} requested to join ${communityName}`;
    await pool.query(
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

    // 7. Return 201 Created with the MembershipDto
    res.status(201).json(newMembership);
  } catch (err) {
    next(err);
  }
}