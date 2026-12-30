import { getAuthHeaders } from './api';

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

export interface CreateRidePayload {
  postType: RidePostType;
  origin: string;
  destination: string;
  departureTime: string;
  seatsTotal: number;
  notes?: string;
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

export async function createRidePost(
  communityId: number,
  payload: CreateRidePayload
): Promise<RidePostDto> {
  const requestBody: CreateRidePayload = {
    postType: payload.postType,
    origin: payload.origin,
    destination: payload.destination,
    departureTime: payload.departureTime,
    seatsTotal: payload.seatsTotal,
    ...(payload.notes !== undefined && payload.notes.trim() !== ''
      ? { notes: payload.notes.trim() }
      : {}),
  };

  const res = await fetch(`/api/communities/${communityId}/rides`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Failed to create ride post.'));
  }

  return (await res.json()) as RidePostDto;
}
