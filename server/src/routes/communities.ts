import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireApprovedMember } from '../middleware/membership';
import { listCommunities, getCommunityDetails } from '../controllers/communitiesRead';
import { requestJoinCommunity } from '../controllers/communitiesJoin';

const router = Router();

/**
 * COM7: List all communities along with the logged-in user's membership status
 * Route: GET /api/communities
 */
router.get('/', requireAuth, listCommunities);

/**
 * COM7: Request to join a community (saved as 'pending' + notify community admins)
 * Route: POST /api/communities/:id/join
 */
router.post('/:id/join', requireAuth, requestJoinCommunity);

/**
 * COM7 / SEC1: Protected community details route (approved members only)
 * Route: GET /api/communities/:id
 */
router.get('/:id', requireAuth, requireApprovedMember, getCommunityDetails);

export default router;
