import { getAuthHeaders } from './api';

export interface PendingJoinRequest {
  id: number;
  userId: number;
  applicantName: string;
  applicantEmail: string;
  communityId: number;
  communityName: string;
  createdAt: string;
}

interface RawJoinRequest {
  id: number;
  userId: number;
  applicantName?: string;
  fullName?: string;
  applicantEmail?: string;
  email?: string;
  communityId: number;
  communityName?: string;
  createdAt: string;
}

function normalizeJoinRequest(row: RawJoinRequest): PendingJoinRequest {
  return {
    id: row.id,
    userId: row.userId,
    applicantName: row.applicantName ?? row.fullName ?? '',
    applicantEmail: row.applicantEmail ?? row.email ?? '',
    communityId: row.communityId,
    communityName: row.communityName ?? '',
    createdAt: row.createdAt,
  };
}

export async function fetchPendingJoinRequests(
  search?: string,
  communityId?: number
): Promise<PendingJoinRequest[]> {
  const params = new URLSearchParams();
  if (search?.trim()) params.set('search', search.trim());
  if (communityId !== undefined) params.set('communityId', String(communityId));

  const query = params.toString() ? `?${params.toString()}` : '';
  const response = await fetch(`/api/admin/join-requests${query}`, {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || err.error || 'Failed to load pending join requests');
  }

  const data = await response.json();
  const rows: RawJoinRequest[] = Array.isArray(data)
    ? data
    : data && Array.isArray(data.requests)
      ? data.requests
      : [];

  return rows.map(normalizeJoinRequest);
}

export async function decideJoinRequest(
  requestId: number,
  decision: 'approved' | 'declined'
): Promise<void> {
  const response = await fetch(`/api/admin/join-requests/${requestId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ status: decision }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(
      err.message || err.error || `Failed to ${decision === 'approved' ? 'approve' : 'decline'} request`
    );
  }
}