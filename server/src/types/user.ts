// Standardized camelCase JSON contract shared with client/src/services/api.ts

export interface UserDto {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  createdAt: string;
  role: 'user' | 'admin';
  adminCommunityIds: number[];
}

export interface AuthResponse {
  token: string;
  user: UserDto;
}

export interface RegisterUserRequest {
  fullName: string;
  email: string;
  phone?: string;
  password?: string;
}

export interface LoginUserRequest {
  email: string;
  password?: string;
}
