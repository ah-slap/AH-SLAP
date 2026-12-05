import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db';
import { CommunityDto, MembershipDto } from '../types/community';

// Keep imports referenced until Days 3–4 implementations use them
void pool;

const router = Router();

/**
 * Day 3 (COM7): List all communities along with the logged-in user's membership status
 * Route: GET /api/communities
 * Middleware to attach once Pair B merges auth.ts: requireAuth
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        // TODO (Pair A - Day 3):
        // 1. Read logged-in userId from req (populated by Pair B's requireAuth middleware).
        // 2. Query PostgreSQL with a LEFT JOIN on community_memberships for that userId:
        //      SELECT c.id, c.name, c.description, c.code,
        //             COALESCE(cm.status, 'none') AS "membershipStatus",
        //             cm.role AS "membershipRole",
        //             c.created_at AS "createdAt"
        //      FROM communities c
        //      LEFT JOIN community_memberships cm
        //        ON cm.community_id = c.id AND cm.user_id = $1
        //      ORDER BY c.id ASC
        // 3. Respond `200 OK` with `result.rows as CommunityDto[]`.
        void req;
        const _unused: CommunityDto[] = [];
        void _unused;
        res.status(501).json({ error: 'TODO: Implement GET /api/communities (COM7 - Day 3)' });
    } catch (err) {
        next(err);
    }
});

/**
 * Day 4 (COM7): Request to join a community (saved as 'pending' + notify community admins)
 * Route: POST /api/communities/:id/join
 * Middleware to attach once Pair B merges auth.ts: requireAuth
 */
router.post('/:id/join', async (req: Request, res: Response, next: NextFunction) => {
    try {
        // TODO (Pair A - Day 4):
        // 1. Parse & validate communityId from req.params.id (return 400/404 if invalid/missing).
        // 2. Read logged-in userId from req (populated by requireAuth).
        // 3. Verify the community exists (return 404 if not found).
        // 4. INSERT into community_memberships (user_id, community_id, role, status)
        //    VALUES ($1, $2, 'member', 'pending')
        //    RETURNING id, user_id AS "userId", community_id AS "communityId",
        //              role, status, created_at AS "createdAt", updated_at AS "updatedAt"
        //    Catch Postgres unique_violation ('23505') and respond 409 Conflict.
        // 5. Insert a notification (type = 'join_request', membership_id = newMembership.id)
        //    for every approved admin of this community.
        // 6. Respond `201 Created` with the created `MembershipDto`.
        void req;
        const _unused: MembershipDto | null = null;
        void _unused;
        res.status(501).json({ error: 'TODO: Implement POST /api/communities/:id/join (COM7 - Day 4)' });
    } catch (err) {
        next(err);
    }
});

/**
 * Day 6 (COM7 / SEC1): Protected community details route (approved members only)
 * Route: GET /api/communities/:id
 * Middleware to attach once Pair B merges auth.ts: requireAuth, requireApprovedMember
 */
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        // TODO (Pair A - Day 6):
        // 1. Protect with Pair B's `requireAuth` and `requireApprovedMember` (blocks pending/declined with 403).
        // 2. Fetch and return the single `CommunityDto` (or 404 if not found).
        void req;
        res.status(501).json({ error: 'TODO: Implement GET /api/communities/:id (Day 6)' });
    } catch (err) {
        next(err);
    }
});

export default router;
