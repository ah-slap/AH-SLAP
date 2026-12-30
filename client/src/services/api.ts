// Standardized camelCase JSON contract matching server/src/types/user.ts
// Always use relative '/api/...' URLs so Vite (dev) and Nginx (Ubuntu) proxy seamlessly.

export interface UserDto {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  createdAt: string;
  role: 'admin' | 'user';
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

/**
 * Returns the Authorization header for protected API requests if a JWT is stored.
 */
export function getAuthHeaders(): Record<string, string> {
  const token = sessionStorage.getItem('authToken');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function checkApiHealth(): Promise<{ status: string; db: string }> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error('Backend health check failed');
  }
  return res.json() as Promise<{ status: string; db: string }>;
}

/**
 * Parses a Fetch API response and throws an Error with the server's message
 * if the HTTP status indicates failure (non-2xx).
 */
async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // Fall back to {} if an error response (e.g., an HTML 502 from a proxy) isn't valid JSON
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new Error(
      data.error || data.message || `Request failed with status ${res.status}`
    );
  }
  return res.json() as Promise<T>;
}

/**
 * Registers a new user via POST /api/users, stores the JWT in sessionStorage,
 * and returns the created UserDto.
 */
export async function registerUser(payload: RegisterUserRequest): Promise<UserDto> {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<AuthResponse>(res);
  sessionStorage.setItem('authToken', data.token);
  return data.user;
}

/**
 * Authenticates an existing user via POST /api/users/login, stores the JWT
 * in sessionStorage, and returns their UserDto.
 */
export async function loginUser(payload: LoginUserRequest): Promise<UserDto> {
  const res = await fetch('/api/users/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<AuthResponse>(res);
  sessionStorage.setItem('authToken', data.token);
  return data.user;
}