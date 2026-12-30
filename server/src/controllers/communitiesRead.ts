import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { CommunityDto } from '../types/community';

/**
 * GET /api/communities
 * Returns all communities along with the logged-in user's membership status and role.
 */
export async function listCommunities(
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

    const result = await pool.query<CommunityDto>(
      `SELECT
         c.id,
         c.name,
         c.description,
         CASE
           WHEN cm.role = 'admin' AND cm.status = 'approved' THEN c.code
           ELSE NULL
         END AS code,
         COALESCE(cm.status, 'none') AS "membershipStatus",
         cm.role AS "membershipRole",
         c.created_at AS "createdAt"
       FROM communities c
       LEFT JOIN community_memberships cm
         ON cm.community_id = c.id AND cm.user_id = $1
       ORDER BY c.id ASC`,
      [userId]
    );

    res.status(200).json(result.rows);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/communities/:id
 * Returns details for a single community.
 * Protected by requireAuth + requireApprovedMember (blocks unapproved users with 403).
 */
export async function getCommunityDetails(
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

    const result = await pool.query<CommunityDto>(
      `SELECT
         c.id,
         c.name,
         c.description,
         CASE
           WHEN cm.role = 'admin' AND cm.status = 'approved' THEN c.code
           ELSE NULL
         END AS code,
         COALESCE(cm.status, 'none') AS "membershipStatus",
         cm.role AS "membershipRole",
         c.created_at AS "createdAt"
       FROM communities c
       LEFT JOIN community_memberships cm
         ON cm.community_id = c.id AND cm.user_id = $1
       WHERE c.id = $2`,
      [userId, communityId]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }

    res.status(200).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
}
