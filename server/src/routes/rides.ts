import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireApprovedMember } from '../middleware/membership';
import { listCommunityRides, getCommunityRideById } from '../controllers/ridesFeed';
import { createCommunityRide, cancelCommunityRide } from '../controllers/ridesCreate';
import { respondToRide, cancelRideResponse } from '../controllers/ridesRespond';
import {
  listRidePassengers,
  decideRidePassenger,
  removeRidePassenger,
} from '../controllers/ridesPassengers';
import { getRideContact } from '../controllers/ridesContact';

const router = Router({ mergeParams: true });

// All ride endpoints require authentication and approved membership in :id
router.use(requireAuth, requireApprovedMember);

// US 9 & 10 (Browse — Pair B)
router.get('/', listCommunityRides);
router.get('/:postId', getCommunityRideById);

// US 7 & 8 (Create & Cancel — Pair A)
router.post('/', createCommunityRide);
router.patch('/:postId/cancel', cancelCommunityRide);

// US 9, 10 (React), Passenger Approval & Management, and US 11 (Exclusive Contact)
router.post('/:postId/respond', respondToRide);
router.delete('/:postId/respond', cancelRideResponse);
router.get('/:postId/passengers', listRidePassengers);
router.patch('/:postId/passengers/:responseId', decideRidePassenger);
router.delete('/:postId/passengers/:responseId', removeRidePassenger);
router.get('/:postId/contact', getRideContact);

export default router;