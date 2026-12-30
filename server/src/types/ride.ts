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
  notes: string;
  createdAt: string;
  isAuthor: boolean;
  hasResponded: boolean;
  myResponseStatus?: RideResponseStatus | null;
  pendingCount?: number;
  acceptedCount?: number;
}

export interface CreateRidePostRequest {
  postType: RidePostType;
  origin: string;
  destination: string;
  departureTime: string;
  seatsTotal?: number;
  notes?: string;
}

export interface RideResponseDto {
  id: number;
  postId: number;
  responderId: number;
  status: RideResponseStatus;
  createdAt: string;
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

export interface RidePassengerActionResult extends RideResponseDto {
  seatsAvailable: number;
  postStatus: RidePostStatus;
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