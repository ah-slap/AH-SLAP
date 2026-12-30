import { Response, NextFunction } from 'express';
import { pool } from '../db';
import { AuthRequest } from '../middleware/auth';
import { MembershipDto } from '../types/community';
import { createNotification } from '../services/notificationService';

interface LockedMembershipRow {
  id: number;
  user_id: number;
  community_id: number;
  status: 'pending' | 'approved' | 'declined';
  community_name: string;
}

// PATCH /api/admin/join-requests/:id
export async function decideJoinRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  // 1. Validate path param (:id) and request body ({ status })
  const membershipId = Number(req.params.id);
  if (!Number.isInteger(membershipId) || membershipId <= 0) {
    res.status(400).json({ error: 'Invalid join request id.' });
    return;
  }

  const { status } = req.body as { status?: string };
  if (status !== 'approved' && status !== 'declined') {
    res.status(400).json({ error: "Status must be 'approved' or 'declined'." });
    return;
  }

  const adminCommunityIds = req.adminCommunityIds ?? [];
  if (adminCommunityIds.length === 0) {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }

  // 2. Acquire dedicated client for an atomic PostgreSQL transaction
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Lock the membership row to prevent concurrent double-decisions (race conditions)
    const lockResult = await client.query<LockedMembershipRow>(
      `SELECT cm.id, cm.user_id, cm.community_id, cm.status, c.name AS community_name
       FROM community_memberships cm
       JOIN communities c ON c.id = cm.community_id
       WHERE cm.id = $1
       FOR UPDATE OF cm`,
      [membershipId]
    );

    const membership = lockResult.rows[0];
    if (!membership) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Join request not found.' });
      return;
    }

    // Ensure the caller is an approved admin of THIS specific community
    if (!adminCommunityIds.includes(membership.community_id)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'You are not an admin of this community.' });
      return;
    }

    // Ensure the request hasn't already been decided
    if (membership.status !== 'pending') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'This join request has already been decided.' });
      return;
    }

    // 3. Update membership status & timestamp, returning camelCase MembershipDto
    const updateResult = await client.query<MembershipDto>(
      `UPDATE community_memberships
       SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING
         id,
         user_id AS "userId",
         community_id AS "communityId",
         role,
         status,
         created_at AS "createdAt",
         updated_at AS "updatedAt"`,
      [status, membershipId]
    );

    // 4. Mark all admins' join_request alerts for this membership as read
    await client.query(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE membership_id = $1 AND type = 'join_request'`,
      [membershipId]
    );

    // 5. Notify the applicant using the SAME transaction client (atomic with COMMIT/ROLLBACK)
    const decisionMessage =
      status === 'approved'
        ? `Your request to join ${membership.community_name} has been approved.`
        : `Your request to join ${membership.community_name} has been declined.`;

    await createNotification(client, {
      userId: membership.user_id,
      membershipId,
      type: 'join_decision',
      message: decisionMessage,
    });

    await client.query('COMMIT');
    res.status(200).json(updateResult.rows[0]);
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