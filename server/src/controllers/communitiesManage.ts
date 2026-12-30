import crypto from 'crypto';
import { Response, NextFunction } from 'express';
import { PoolClient } from 'pg';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { CommunityDto } from '../types/community';

const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ACCESS_CODE_LENGTH = 8;
const MAX_CODE_GENERATION_ATTEMPTS = 5;

function generateAccessCode(): string {
  const bytes = crypto.randomBytes(ACCESS_CODE_LENGTH);
  let raw = '';
  for (let i = 0; i < ACCESS_CODE_LENGTH; i += 1) {
    raw += ACCESS_CODE_ALPHABET[bytes[i] % ACCESS_CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

async function getUserAccess(
  client: PoolClient,
  userId: number
): Promise<{ role: 'user' | 'admin'; adminCommunityIds: number[] }> {
  const result = await client.query<{ community_id: number }>(
    `SELECT community_id
     FROM community_memberships
     WHERE user_id = $1 AND role = 'admin' AND status = 'approved'
     ORDER BY community_id ASC`,
    [userId]
  );

  const adminCommunityIds = result.rows.map((row) => row.community_id);
  return {
    role: adminCommunityIds.length > 0 ? 'admin' : 'user',
    adminCommunityIds,
  };
}

/**
 * POST /api/communities
 * Creates a new community and adds the creator as an approved admin in one transaction.
 * Returns the created community along with the user's updated role & adminCommunityIds.
 */
export async function createCommunity(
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

    const body = (req.body ?? {}) as {
      name?: unknown;
      description?: unknown;
    };

    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
      res.status(400).json({ error: 'Community name is required.' });
      return;
    }

    if (name.length > 100) {
      res
        .status(400)
        .json({ error: 'Community name must be at most 100 characters.' });
      return;
    }

    if (body.description !== undefined && typeof body.description !== 'string') {
      res.status(400).json({ error: 'Description must be a string.' });
      return;
    }
    const description =
      typeof body.description === 'string' ? body.description.trim() : '';

    const client = await pool.connect();
    try {
      for (let attempt = 1; attempt <= MAX_CODE_GENERATION_ATTEMPTS; attempt += 1) {
        const generatedCode = generateAccessCode();
        try {
          await client.query('BEGIN');

          const communityResult = await client.query<{
            id: number;
            name: string;
            description: string;
            code: string;
            createdAt: string;
          }>(
            `INSERT INTO communities (name, description, code)
             VALUES ($1, $2, $3)
             RETURNING id, name, description, code, created_at AS "createdAt"`,
            [name, description, generatedCode]
          );

          const createdRow = communityResult.rows[0];

          await client.query(
            `INSERT INTO community_memberships (user_id, community_id, role, status)
             VALUES ($1, $2, 'admin', 'approved')`,
            [userId, createdRow.id]
          );

          const access = await getUserAccess(client, userId);

          await client.query('COMMIT');

          const community: CommunityDto = {
            id: createdRow.id,
            name: createdRow.name,
            description: createdRow.description,
            code: createdRow.code,
            membershipStatus: 'approved',
            membershipRole: 'admin',
            createdAt: createdRow.createdAt,
          };

          res.status(201).json({
            community,
            role: access.role,
            adminCommunityIds: access.adminCommunityIds,
          });
          return;
        } catch (err: unknown) {
          try {
            await client.query('ROLLBACK');
          } catch {
            // Ignore rollback error if connection was already closed
          }

          const pgErr = err as { code?: string; constraint?: string };
          if (pgErr?.code === '23505') {
            if (pgErr.constraint?.includes('code')) {
              if (attempt < MAX_CODE_GENERATION_ATTEMPTS) {
                continue;
              }
              res
                .status(500)
                .json({ error: 'Failed to generate a unique access code. Please try again.' });
              return;
            }
            res
              .status(409)
              .json({ error: 'A community with this name already exists.' });
            return;
          }

          throw err;
        }
      }
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/communities/:id/membership
 * Removes the logged-in user's membership from a community.
 * Blocks the sole approved admin with 409 Conflict.
 */
export async function leaveCommunity(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const communityId = Number(req.params.id);
    if (!Number.isInteger(communityId) || communityId <= 0) {
      res.status(400).json({ error: 'Invalid community ID.' });
      return;
    }

    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Lock the community row so concurrent admin leaves cannot race
      const communityResult = await client.query<{ id: number }>(
        'SELECT id FROM communities WHERE id = $1 FOR UPDATE',
        [communityId]
      );
      if (communityResult.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Community not found.' });
        return;
      }

      const membershipResult = await client.query<{
        id: number;
        role: string;
        status: string;
      }>(
        `SELECT id, role, status
         FROM community_memberships
         WHERE user_id = $1 AND community_id = $2
         FOR UPDATE`,
        [userId, communityId]
      );

      if (membershipResult.rows.length === 0) {
        await client.query('ROLLBACK');
        res
          .status(404)
          .json({ error: 'You are not a member of this community.' });
        return;
      }

      const membership = membershipResult.rows[0];

      if (membership.role === 'admin' && membership.status === 'approved') {
        const adminCountResult = await client.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count
           FROM community_memberships
           WHERE community_id = $1
             AND role = 'admin'
             AND status = 'approved'`,
          [communityId]
        );

        const approvedAdminCount = adminCountResult.rows[0]?.count ?? 0;
        if (approvedAdminCount <= 1) {
          await client.query('ROLLBACK');
          res.status(409).json({
            error: 'Cannot leave community as the sole approved admin.',
          });
          return;
        }
      }

      await client.query('DELETE FROM community_memberships WHERE id = $1', [
        membership.id,
      ]);

      const access = await getUserAccess(client, userId);

      await client.query('COMMIT');

      res.status(200).json({
        message: 'Successfully left the community.',
        communityId,
        role: access.role,
        adminCommunityIds: access.adminCommunityIds,
      });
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
