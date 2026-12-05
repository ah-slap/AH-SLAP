// Standardized camelCase JSON contract shared with client/src/services/communitiesApi.ts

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