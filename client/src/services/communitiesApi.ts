import { getAuthHeaders } from './api';

export type MembershipStatus = 'none' | 'pending' | 'approved' | 'declined';
export type MembershipRole = 'member' | 'admin';

export interface CommunityDto {
  id: number;
  name: string;
  description: string;
  code: string;
  membershipStatus: MembershipStatus;
  membershipRole: MembershipRole | null;
  createdAt: string;
}

export interface MembershipDto {
  id: number;
  userId: number;
  communityId: number;
  role: MembershipRole;
  status: Exclude<MembershipStatus, 'none'>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCommunityRequest {
  name: string;
  description?: string;
  code: string;
}

export interface CreateCommunityResponse {
  community: CommunityDto;
  role: 'admin' | 'user';
  adminCommunityIds?: number[];
}

export interface LeaveCommunityResponse {
  message?: string;
  role?: 'admin' | 'user';
  adminCommunityIds?: number[];
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchCommunities(): Promise<CommunityDto[]> {
  const res = await fetch('/api/communities', {
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to load communities.'));
  }

  return (await res.json()) as CommunityDto[];
}

export async function requestJoinCommunity(communityId: number): Promise<MembershipDto> {
  const res = await fetch(`/api/communities/${communityId}/join`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to submit join request.'));
  }

  return (await res.json()) as MembershipDto;
}

export async function createCommunity(
  payload: CreateCommunityRequest
): Promise<CreateCommunityResponse> {
  const res = await fetch('/api/communities', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      name: payload.name,
      description: payload.description ?? '',
      code: payload.code,
    }),
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to create community.'));
  }

  const data = (await res.json()) as
    | (Partial<CreateCommunityResponse> & { community?: Partial<CommunityDto> })
    | Partial<CommunityDto>;

  const rawCommunity =
    data && typeof data === 'object' && 'community' in data && data.community
      ? data.community
      : (data as Partial<CommunityDto>);

  const community: CommunityDto = {
    id: rawCommunity.id as number,
    name: rawCommunity.name ?? payload.name,
    description: rawCommunity.description ?? payload.description ?? '',
    code: rawCommunity.code ?? payload.code,
    membershipStatus: rawCommunity.membershipStatus ?? 'approved',
    membershipRole: rawCommunity.membershipRole ?? 'admin',
    createdAt: rawCommunity.createdAt ?? new Date().toISOString(),
  };

  const role: 'admin' | 'user' =
    data && typeof data === 'object' && 'role' in data && data.role
      ? data.role
      : 'admin';

  const adminCommunityIds =
    data &&
    typeof data === 'object' &&
    'adminCommunityIds' in data &&
    Array.isArray(data.adminCommunityIds)
      ? data.adminCommunityIds
      : undefined;

  return { community, role, adminCommunityIds };
}

export async function leaveCommunity(
  communityId: number
): Promise<LeaveCommunityResponse> {
  const res = await fetch(`/api/communities/${communityId}/membership`, {
    method: 'DELETE',
    headers: {
      ...getAuthHeaders(),
    },
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to leave community.'));
  }

  try {
    return (await res.json()) as LeaveCommunityResponse;
  } catch {
    return {};
  }
}