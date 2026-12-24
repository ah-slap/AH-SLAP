import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireApprovedMember } from '../middleware/membership';
import { listCommunities, getCommunityDetails } from '../controllers/communitiesRead';
import { requestJoinCommunity } from '../controllers/communitiesJoin';
import { createCommunity, leaveCommunity } from '../controllers/communitiesManage';
import ridesRouter from './rides';

const router = Router();

/**
 * COM7: List all communities along with the logged-in user's membership status
 * Route: GET /api/communities
 */
router.get('/', requireAuth, listCommunities);

/**
 * S3: Create a new community and assign the creator as an approved admin
 * Route: POST /api/communities
 */
router.post('/', requireAuth, createCommunity);

/**
 * COM7: Request to join a community (saved as 'pending' + notify community admins)
 * Route: POST /api/communities/:id/join
 */
router.post('/:id/join', requireAuth, requestJoinCommunity);

/**
 * S3: Leave a community (blocks sole approved admin with 409)
 * Route: DELETE /api/communities/:id/membership
 */
router.delete('/:id/membership', requireAuth, leaveCommunity);

/**
 * US 5-11: Community rides sub-router (mounted behind requireAuth + requireApprovedMember)
 * Base route: /api/communities/:id/rides
 */
router.use('/:id/rides', ridesRouter);

/**
 * COM7 / SEC1: Protected community details route (approved members only)
 * Route: GET /api/communities/:id
 */
router.get('/:id', requireAuth, requireApprovedMember, getCommunityDetails);

export default router;
