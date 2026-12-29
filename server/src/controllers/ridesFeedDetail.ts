import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { RidePostDto } from '../types/ride';
import { RIDE_FEED_SELECT_SQL, parsePositiveIntParam } from './ridesFeedSql';

export async function getCommunityRideById(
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
    if (communityId === null) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    const postId = parsePositiveIntParam(req.params.postId);
    if (postId === null) {
      res.status(400).json({ error: 'Invalid ride post ID.' });
      return;
    }

    const sql = `
      ${RIDE_FEED_SELECT_SQL}
      WHERE rp.id = $2 AND rp.community_id = $3
    `;
    const result = await pool.query<RidePostDto>(sql, [userId, postId, communityId]);

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Ride post not found.' });
      return;
    }

    res.status(200).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
}