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