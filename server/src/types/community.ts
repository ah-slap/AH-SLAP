// Standardized camelCase JSON contract shared with client/src/services/communitiesApi.ts

export type MembershipStatus = 'none' | 'pending' | 'approved' | 'declined';
export type MembershipRole = 'member' | 'admin';
export type NotificationType = 'join_request' | 'join_decision' | 'general';

export interface CommunityDto {
    id: number;
    name: string;
    description: string;
    code: string | null;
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

export interface JoinRequestDto {
    id: number;
    userId: number;
    fullName: string;
    email: string;
    communityId: number;
    communityName: string;
    status: 'pending' | 'approved' | 'declined';
    createdAt: string;
}

export interface NotificationDto {
    id: number;
    userId: number;
    membershipId: number | null;
    type: NotificationType;
    message: string;
    isRead: boolean;
    createdAt: string;
}