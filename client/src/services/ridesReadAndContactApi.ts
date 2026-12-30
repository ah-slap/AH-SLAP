import { getAuthHeaders } from './api';
import type { CommunityDto } from './communitiesApi';

export type RidePostType = 'request' | 'offer';
export type RidePostStatus = 'open' | 'matched' | 'cancelled';
export type RideResponseStatus = 'pending' | 'accepted' | 'declined' | 'removed' | 'cancelled';

export interface RidePostDto {
  id: number;
  communityId: number;
  authorId: number;
  authorName: string;
  postType: RidePostType;
  origin: string;
  destination: string;
  departureTime: string;
  seatsTotal: number;
  seatsAvailable: number;
  status: RidePostStatus;
  notes: string | null;
  createdAt: string;
  isAuthor: boolean;
  hasResponded: boolean;
  myResponseStatus?: RideResponseStatus | null;
  pendingCount?: number;
  acceptedCount?: number;
}

export interface RideFeedFilters {
  type?: RidePostType;
  origin?: string;
  destination?: string;
  username?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface RideResponseActionResult {
  id: number;
  postId: number;
  responderId: number;
  status: RideResponseStatus;
  createdAt: string;
  seatsAvailable: number;
  postStatus: RidePostStatus;
}

export interface RidePassengerDto {
  id: number;
  postId: number;
  responderId: number;
  fullName: string;
  status: 'pending' | 'accepted';
  createdAt: string;
}

export interface RidePassengersResponse {
  postId: number;
  seatsTotal: number;
  seatsAvailable: number;
  postStatus: RidePostStatus;
  passengers: RidePassengerDto[];
}

export interface RidePassengerActionResult extends RideResponseActionResult {
  pendingCount: number;
  acceptedCount: number;
}

export interface ContactPersonDto {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
}

export interface RideContactDto {
  postId: number;
  author: ContactPersonDto;
  responders: ContactPersonDto[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseError(res: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    return new ApiError(body.error || body.message || fallback, res.status);
  } catch {
    return new ApiError(fallback, res.status);
  }
}

/**
 * Fetches details for a single community (GET /api/communities/:id).
 * Requires approved membership; returns 403 for unapproved users.
 */
export async function fetchCommunityDetails(communityId: number): Promise<CommunityDto> {
  const res = await fetch(`/api/communities/${communityId}`, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load community details.');
  }

  return (await res.json()) as CommunityDto;
}

/**
 * Fetches active ('open' and 'matched') rides for a community with optional filters.
 * Omits `type` when unfiltered and omits blank query params.
 */
export async function fetchCommunityRides(
  communityId: number,
  filters?: RideFeedFilters
): Promise<RidePostDto[]> {
  const params = new URLSearchParams();

  if (filters?.type === 'request' || filters?.type === 'offer') {
    params.set('type', filters.type);
  }
  if (filters?.origin && filters.origin.trim() !== '') {
    params.set('origin', filters.origin.trim());
  }
  if (filters?.destination && filters.destination.trim() !== '') {
    params.set('destination', filters.destination.trim());
  }
  if (filters?.username && filters.username.trim() !== '') {
    params.set('username', filters.username.trim());
  }
  if (filters?.search && filters.search.trim() !== '') {
    params.set('search', filters.search.trim());
  }
  if (filters?.from && filters.from.trim() !== '') {
    params.set('from', filters.from.trim());
  }
  if (filters?.to && filters.to.trim() !== '') {
    params.set('to', filters.to.trim());
  }

  const query = params.toString();
  const url = query
    ? `/api/communities/${communityId}/rides?${query}`
    : `/api/communities/${communityId}/rides`;

  const res = await fetch(url, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load community rides.');
  }

  return (await res.json()) as RidePostDto[];
}

/**
 * Fetches a single ride post by ID (returns 200 even if status is 'cancelled').
 */
export async function fetchRideById(
  communityId: number,
  postId: number
): Promise<RidePostDto> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}`, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load ride post.');
  }

  return (await res.json()) as RidePostDto;
}

/**
 * Responds to a ride offer (claim seat) or ride request (offer to drive).
 */
export async function respondToRide(
  communityId: number,
  postId: number
): Promise<RideResponseActionResult> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}/respond`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to respond to ride.');
  }

  return (await res.json()) as RideResponseActionResult;
}

/**
 * Cancels the logged-in user's accepted response on a ride and restores the seat.
 */
export async function cancelRideResponse(
  communityId: number,
  postId: number
): Promise<RideResponseActionResult> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}/respond`, {
    method: 'DELETE',
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to cancel ride response.');
  }

  return (await res.json()) as RideResponseActionResult;
}

/**
 * Author-only cancellation of a ride post (PATCH /api/communities/:id/rides/:postId/cancel).
 */
export async function cancelRidePost(
  communityId: number,
  postId: number
): Promise<RidePostDto> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}/cancel`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to cancel ride post.');
  }

  return (await res.json()) as RidePostDto;
}

/**
 * Fetches pending and accepted passengers for a ride post (author-only).
 */
export async function fetchRidePassengers(
  communityId: number,
  postId: number
): Promise<RidePassengersResponse> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}/passengers`, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load passengers.');
  }

  return (await res.json()) as RidePassengersResponse;
}

/**
 * Approves or declines a pending passenger request (author-only).
 */
export async function decideRidePassenger(
  communityId: number,
  postId: number,
  responseId: number,
  decision: 'approve' | 'decline'
): Promise<RidePassengerActionResult> {
  const res = await fetch(
    `/api/communities/${communityId}/rides/${postId}/passengers/${responseId}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ decision }),
    }
  );

  if (!res.ok) {
    throw await parseError(res, `Failed to ${decision} passenger.`);
  }

  return (await res.json()) as RidePassengerActionResult;
}

/**
 * Removes an accepted passenger from a ride post (author-only), freeing their seat.
 */
export async function removeRidePassenger(
  communityId: number,
  postId: number,
  responseId: number
): Promise<RidePassengerActionResult> {
  const res = await fetch(
    `/api/communities/${communityId}/rides/${postId}/passengers/${responseId}`,
    {
      method: 'DELETE',
      headers: {
        ...getAuthHeaders(),
      },
    }
  );

  if (!res.ok) {
    throw await parseError(res, 'Failed to remove passenger.');
  }

  return (await res.json()) as RidePassengerActionResult;
}

/**
 * Fetches exclusive participant-only contact info for a matched ride (US 11).
 * Returns 403 for bystanders, 409 for cancelled posts, 200 with empty responders if author has 0 matches.
 */
export async function fetchRideContact(
  communityId: number,
  postId: number
): Promise<RideContactDto> {
  const res = await fetch(`/api/communities/${communityId}/rides/${postId}/contact`, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load contact information.');
  }

  return (await res.json()) as RideContactDto;
}
