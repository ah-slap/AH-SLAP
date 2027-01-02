import { getAuthHeaders } from './api';
import type { RidePostStatus, RidePostType } from './ridesReadAndContactApi';

/**
 * Custom error class that preserves the HTTP status code (e.g., 400, 403, 404, 409)
 * alongside the server's error message, matching ApiError in ridesReadAndContactApi.ts.
 */
export class ModerationApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ModerationApiError';
    this.status = status;
  }
}

/**
 * Safely extracts `{ error }` or `{ message }` from failed HTTP responses.
 * Uses try/catch so non-JSON responses (like an Nginx 502 HTML page) don't crash the UI.
 */
async function parseError(res: Response, fallback: string): Promise<ModerationApiError> {
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    return new ModerationApiError(body.error || body.message || fallback, res.status);
  } catch {
    return new ModerationApiError(fallback, res.status);
  }
}


// US #4 & US #2: Complaints DTOs 
export type ComplaintStatus = 'open' | 'resolved';
export type ComplaintAdminAction = 'none' | 'warned' | 'banned' | null;
export type ResolveComplaintAction = 'dismiss' | 'warn' | 'ban';
export type ComplaintStatusFilter = 'open' | 'all';

/** Request body for POST /api/communities/:id/complaints */
export interface CreateComplaintRequest {
  reportedUserId: number;
  reason: string;
  ridePostId?: number; // Optional — omitted when complaint is not tied to a specific ride
}

/** Shape of a single complaint */
export interface ComplaintDto {
  id: number;
  communityId: number;
  communityName?: string;
  reporterId: number;
  reporterName: string;
  reportedUserId: number;
  reportedUserName: string;
  ridePostId: number | null;
  reason: string;
  status: ComplaintStatus;
  adminAction: ComplaintAdminAction;
  createdAt: string;
  resolvedAt?: string | null;
}

/** Response returned by PATCH /api/admin/complaints/:id */
export interface ResolveComplaintResponse {
  complaint?: ComplaintDto;
  message?: string;
  cancelledRidesCount?: number;
  cancelledResponsesCount?: number;
}

/** Normalized shape for approved members returned from GET /api/communities/:id/members */
export interface CommunityMemberDto {
  userId: number;
  fullName: string;
  role: 'member' | 'admin';
}


// US #3: Ongoing Rides DTOs 

export type RideParticipantResponseStatus = 'accepted' | 'pending' | 'cancelled';

/** Author or responder entry inside ride.participants */
export interface AdminRideParticipantDto {
  userId: number;
  fullName: string;
  email?: string;
  phone?: string | null;
  responseStatus?: RideParticipantResponseStatus; // Present on responders
}

/** Active ('open' or 'matched') ride returned by GET /api/admin/rides */
export interface AdminOngoingRideDto {
  id: number;
  communityId: number;
  communityName?: string;
  postType: RidePostType; // 'offer' | 'request'
  origin: string;
  destination: string;
  departureTime: string;
  seatsTotal: number;
  seatsAvailable: number;
  status: Exclude<RidePostStatus, 'cancelled'>; // Only 'open' | 'matched' rides are ongoing
  notes?: string | null;
  createdAt: string;
  participants: {
    author: AdminRideParticipantDto;
    responders: AdminRideParticipantDto[];
  };
}

export interface RemoveRideResponse {
  message?: string;
  postId?: number;
}


//  API Functions

/**
 * [US #4 — Used in ComplaintModal]
 * Submits a complaint against another approved member of a community.
 * POST /api/communities/:id/complaints -> 201 Created
 */
export async function submitComplaint(
  communityId: number,
  payload: CreateComplaintRequest
): Promise<ComplaintDto> {
  const res = await fetch(`/api/communities/${communityId}/complaints`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(), // Attaches Authorization: Bearer <token> from sessionStorage
    },
    body: JSON.stringify({
      reportedUserId: payload.reportedUserId,
      reason: payload.reason.trim(),
      // Only include ridePostId in JSON if the user actually provided one
      ...(payload.ridePostId !== undefined ? { ridePostId: payload.ridePostId } : {}),
    }),
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to submit complaint.');
  }

  return (await res.json()) as ComplaintDto;
}

/**
 * [US #2 — Used in AdminComplaintsPage]
 * Fetches complaints for communities the caller administers.
 * GET /api/admin/complaints?communityId=&status=open|all
 */
export async function fetchAdminComplaints(filters?: {
  communityId?: number;
  status?: ComplaintStatusFilter;
}): Promise<ComplaintDto[]> {
  const params = new URLSearchParams();
  if (filters?.communityId !== undefined) {
    params.set('communityId', String(filters.communityId));
  }
  if (filters?.status) {
    params.set('status', filters.status);
  }

  const query = params.toString();
  const url = query ? `/api/admin/complaints?${query}` : '/api/admin/complaints';

  const res = await fetch(url, {
    headers: { ...getAuthHeaders() },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load complaints.');
  }

  // Defensive: handles both raw arrays `[...]` and wrapped objects `{ complaints: [...] }`
  const data = (await res.json()) as ComplaintDto[] | { complaints?: ComplaintDto[] };
  return Array.isArray(data) ? data : (data.complaints ?? []);
}

/**
 * [US #2 — Used in AdminComplaintsPage]
 * Resolves a complaint by dismissing it, warning the user, or banning them.
 * PATCH /api/admin/complaints/:id
 */
export async function resolveAdminComplaint(
  complaintId: number,
  action: ResolveComplaintAction
): Promise<ResolveComplaintResponse> {
  const res = await fetch(`/api/admin/complaints/${complaintId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ action }),
  });

  if (!res.ok) {
    throw await parseError(res, `Failed to ${action} complaint.`);
  }

  return (await res.json()) as ResolveComplaintResponse;
}

/**
 * [US #3 — Used in AdminOngoingRidesPage]
 * Fetches active ('open' / 'matched') rides along with author & responders.
 * GET /api/admin/rides?communityId=
 */
export async function fetchAdminOngoingRides(
  communityId?: number
): Promise<AdminOngoingRideDto[]> {
  const params = new URLSearchParams();
  if (communityId !== undefined) {
    params.set('communityId', String(communityId));
  }

  const query = params.toString();
  const url = query ? `/api/admin/rides?${query}` : '/api/admin/rides';

  const res = await fetch(url, {
    headers: { ...getAuthHeaders() },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load ongoing rides.');
  }

  // Defensive: handles both raw arrays `[...]` and wrapped objects `{ rides: [...] }`
  const data = (await res.json()) as AdminOngoingRideDto[] | { rides?: AdminOngoingRideDto[] };
  return Array.isArray(data) ? data : (data.rides ?? []);
}

/**
 * [US #3 — Used in AdminOngoingRidesPage]
 * Admin cancels/removes an ongoing ride and triggers notifications to all participants.
 * DELETE /api/admin/rides/:postId
 */
export async function removeAdminRide(postId: number): Promise<RemoveRideResponse> {
  const res = await fetch(`/api/admin/rides/${postId}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to remove ride.');
  }

  // Works whether Pair B returns `204 No Content` (empty body) or `200 OK` JSON
  if (res.status === 204) {
    return { postId };
  }

  return (await res.json().catch(() => ({ postId }))) as RemoveRideResponse;
}

/**
 * [US #4 Helper — Used in ComplaintModal for the reported-user picker]
 * Fetches approved members of a community 
 * GET /api/communities/:id/members
 */
export async function fetchCommunityMembers(
  communityId: number
): Promise<CommunityMemberDto[]> {
  const res = await fetch(`/api/communities/${communityId}/members`, {
    headers: { ...getAuthHeaders() },
  });

  if (!res.ok) {
    throw await parseError(res, 'Failed to load community members.');
  }

  // Normalizes both `userId` and `id` keys in case Pair A uses either one
  const raw = (await res.json()) as
    | Array<{ userId?: number; id?: number; fullName: string; role?: 'member' | 'admin' }>
    | { members?: Array<{ userId?: number; id?: number; fullName: string; role?: 'member' | 'admin' }> };

  const rows = Array.isArray(raw) ? raw : (raw.members ?? []);
  return rows.map((m) => ({
    userId: m.userId ?? (m.id as number),
    fullName: m.fullName,
    role: m.role ?? 'member',
  }));
}