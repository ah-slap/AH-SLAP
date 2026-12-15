import {Router} from 'express';
import { requireAuth, requireCommunityAdmin } from '../middleware/auth';
import { getPendingJoinRequests } from '../controllers/adminRequestsList';
import { decideJoinRequest } from '../controllers/adminDecision';
//router for /api/admin endpoints 
const router = Router();

router.get('/join-requests', requireAuth, requireCommunityAdmin, getPendingJoinRequests);
router.patch('/join-requests/:id', requireAuth, requireCommunityAdmin, decideJoinRequest);
//export so index.ts can mount it
export default router;
