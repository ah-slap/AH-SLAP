/**
 * Authentication & Admin RBAC Middleware (Express)
 *
 * Middleware functions act as security checkpoints that run between an incoming
 * HTTP request and the final route handler (controller). Each middleware either:
 *   - Rejects the request early with an error status (401 / 403), or
 *   - Attaches verified data to `req` and calls `next()` to pass control forward.
 *
 * Example request flow (e.g., PATCH /api/admin/join-requests/:id):
 *   Client Request
 *     -> [1] requireAuth           (verifies Bearer JWT -> sets req.userId or returns 401)
 *     -> [2] requireCommunityAdmin (checks DB admin roles -> sets req.adminCommunityIds or returns 403)
 *     -> [3] Controller            (executes business logic and returns 200)
 */


import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../db';

export interface AuthRequest extends Request {
  userId?: number;
  adminCommunityIds?: number[];
}

interface JwtPayload {
  userId: number;
}

function getJwtSecret(): string {
  const secret =
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'test' ? 'test-secret' : '');
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }
  return secret;
}

// Middleware 1: Verify Bearer JWT and attach req.userId
export function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as JwtPayload;

    if (typeof decoded?.userId !== 'number') {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    req.userId = decoded.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

// Middleware 2: Load approved admin communities from DB and enforce admin RBAC
export async function requireCommunityAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const result = await pool.query<{ community_id: number }>(
      `SELECT community_id
       FROM community_memberships
       WHERE user_id = $1 AND role = 'admin' AND status = 'approved'`,
      [req.userId]
    );

    const adminCommunityIds = result.rows.map((row) => row.community_id);
    if (adminCommunityIds.length === 0) {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }

    req.adminCommunityIds = adminCommunityIds;

    // If ?communityId= is provided in the query string, validate it and verify admin access
    if (req.query.communityId !== undefined && req.query.communityId !== '') {
      const requestedCommunityId = Number(req.query.communityId);
      if (!Number.isInteger(requestedCommunityId) || requestedCommunityId <= 0) {
        res.status(400).json({ error: 'Invalid communityId.' });
        return;
      }
      if (!adminCommunityIds.includes(requestedCommunityId)) {
        res.status(403).json({ error: 'You are not an admin of this community.' });
        return;
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}