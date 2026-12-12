import {Router} from 'express';
import { requireAuth, requireCommunityAdmin } from '../middleware/auth';
import { getPendingJoinRequests } from '../controllers/adminRequestsList';
//router for /api/admin endpoints 
const router = Router();

router.get('/join-requests', requireAuth, requireCommunityAdmin, getPendingJoinRequests);
//export so index.ts can mount it
export default router;
