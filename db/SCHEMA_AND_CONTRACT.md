# Ah-Slap! — Database Schema & API JSON Contract (COM7 + SEC1)

Shared reference for **Pairs A, B, C, and D** so backend routes, RBAC middleware, frontend API clients, and tests stay aligned.

- **Naming rule:** PostgreSQL columns use `snake_case`; all JSON request/response payloads use `camelCase`.
- **Error format:** All non-2xx responses return `{ "error": "<human-readable message>" }`.

---

## 1. PostgreSQL Schema (`db/init.sql`)

### `users`
| Column | Type & Constraints | Notes |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | |
| `full_name` | `VARCHAR(100) NOT NULL` | |
| `email` | `VARCHAR(255) UNIQUE NOT NULL` | Stored lowercase (`trim().toLowerCase()`) |
| `phone` | `VARCHAR(20)` | Optional (`NULL` allowed) |
| `password_hash` | `TEXT NOT NULL` | `bcryptjs` hash (never returned in JSON) |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

### `communities`
| Column | Type & Constraints | Notes |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | |
| `name` | `VARCHAR(100) UNIQUE NOT NULL` | |
| `description` | `TEXT NOT NULL DEFAULT ''` | |
| `code` | `VARCHAR(100) UNIQUE NOT NULL` | Unique community identifier/code |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

### `community_memberships`
| Column | Type & Constraints | Notes |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | Used as `:id` in `PATCH /api/admin/join-requests/:id` |
| `user_id` | `INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE` | |
| `community_id` | `INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE` | |
| `role` | `VARCHAR(20) NOT NULL DEFAULT 'member'` | `CHECK (role IN ('member', 'admin'))` — per-community role |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'pending'` | `CHECK (status IN ('pending', 'approved', 'declined'))` |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` | Updated when admin approves/declines |
| *(constraint)* | `UNIQUE (user_id, community_id)` | Prevents duplicate join requests (Postgres code `23505` → `409`) |

### `notifications`
| Column | Type & Constraints | Notes |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | |
| `user_id` | `INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Recipient user |
| `membership_id` | `INTEGER REFERENCES community_memberships(id) ON DELETE CASCADE` | Links all admin alerts for the same join request (`NULL` for general alerts) |
| `type` | `VARCHAR(30) NOT NULL DEFAULT 'general'` | `CHECK (type IN ('join_request', 'join_decision', 'general'))` |
| `message` | `TEXT NOT NULL` | Displayed in `NotificationsPanel.tsx` |
| `is_read` | `BOOLEAN NOT NULL DEFAULT FALSE` | Unread badge counts rows where `is_read = FALSE` |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` | Sort newest first (`ORDER BY created_at DESC`) |

### Multi-Admin Notification Behavior
1. **On `POST /api/communities/:id/join` (Pair A):** Insert one `notifications` row per approved admin of that community (`WHERE community_id = $1 AND role = 'admin' AND status = 'approved'`), with `membership_id = <new membership id>` and `type = 'join_request'`.
2. **On `PATCH /api/admin/join-requests/:id` (Pair B):** Inside one SQL transaction:
   - Update `community_memberships` (`status = 'approved' | 'declined'`, `updated_at = CURRENT_TIMESTAMP`) where `id = $1 AND status = 'pending'` (return `409` if already decided).
   - Clear all admins' alerts for that request: `UPDATE notifications SET is_read = TRUE WHERE membership_id = $1 AND type = 'join_request';`
   - Insert one `type = 'join_decision'` notification for the applicant.

### Pre-Seeded Test Data (`db/init.sql`)
- **Regular user:** `test@campus.technion.ac.il` / password `test`
- **Admin user:** `testa@campus.technion.ac.il` / password `admin123` *(approved `admin` of `com_a`)*
- **Communities:** `com_a` (`code_a`), `com_b` (`code_b`)

---

## 2. Role & Auth Sync Notes (Pairs A, B, D)

- **Per-community admin:** Admin status is stored in `community_memberships.role` (not on `users`), so a user can be an admin of `com_a` and a regular member of `com_b`.
- **Computing `role` in `UserDto` (for Pair D's `<AdminRoute>`):**
  - `POST /api/users/login` computes `role: 'admin' | 'user'` (and optionally `adminCommunityIds: number[]`) by checking whether the user has at least one row in `community_memberships` with `role = 'admin' AND status = 'approved'`.
- **`requireAuth` transport (confirm with Pair B):**
  - All authenticated endpoints below expect the caller's auth credential (e.g., `Authorization: Bearer <token>` or `x-user-id` header — finalize in Day 1 sync with Pair B) and return **`401 Unauthorized`** if missing/invalid, or **`403 Forbidden`** if the user lacks the required community role/membership.

---

## 3. Shared TypeScript DTOs

```ts
export type MembershipStatus = 'none' | 'pending' | 'approved' | 'declined';
export type MembershipRole = 'member' | 'admin';
export type NotificationType = 'join_request' | 'join_decision' | 'general';

export interface UserDto {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  role: 'user' | 'admin';          // 'admin' if approved admin in >= 1 community
  adminCommunityIds?: number[];    // optional list of community IDs user administers
  createdAt: string;
}

export interface CommunityDto {
  id: number;
  name: string;
  description: string;
  code: string;
  membershipStatus: MembershipStatus;
  membershipRole: MembershipRole | null; // null if membershipStatus === 'none'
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
  id: number;                      // community_memberships.id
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
```

---

## 4. API Endpoint Contracts

### Pair A — Communities (COM7)

#### `GET /api/communities`
- **Middleware:** `requireAuth`
- **Response `200 OK`:** `CommunityDto[]`
```json
[
  {
    "id": 1,
    "name": "com_a",
    "description": "General community (a) for all users",
    "code": "code_a",
    "membershipStatus": "none",
    "membershipRole": null,
    "createdAt": "2026-12-05T12:00:00.000Z"
  }
]
```

#### `POST /api/communities/:id/join`
- **Middleware:** `requireAuth`
- **Request Body:** `{}` *(none required; user comes from `requireAuth`)*
- **Response `201 Created`:** `MembershipDto`
```json
{
  "id": 4,
  "userId": 1,
  "communityId": 1,
  "role": "member",
  "status": "pending",
  "createdAt": "2026-12-05T12:15:00.000Z",
  "updatedAt": "2026-12-05T12:15:00.000Z"
}
```
- **Errors:**
  - `401` — Not authenticated
  - `404` — `{ "error": "Community not found." }`
  - `409` — `{ "error": "You have already requested to join this community." }`

#### `GET /api/communities/:id` *(Week 2 / Day 6 — Protected Community Details)*
- **Middleware:** `requireAuth`, `requireApprovedMember`
- **Response `200 OK`:** `CommunityDto` (only accessible when `status === 'approved'`)
- **Errors:** `401` unauthenticated, `403` pending/declined/non-member, `404` not found

---

### Pair B — Admin Join Requests & Notifications (SEC1)

#### `GET /api/admin/join-requests`
- **Middleware:** `requireAuth`, `requireCommunityAdmin`
- **Query Params (all optional):**
  - `search` — case-insensitive filter on applicant `fullName`, `email`, or `communityName`
  - `communityId` — filter to a specific community administered by the caller
- **Response `200 OK`:** `JoinRequestDto[]` (returns `'pending'` requests for communities the caller administers)
```json
[
  {
    "id": 4,
    "userId": 1,
    "fullName": "Test Student",
    "email": "test@campus.technion.ac.il",
    "communityId": 1,
    "communityName": "com_a",
    "status": "pending",
    "createdAt": "2026-12-05T12:15:00.000Z"
  }
]
```
- **Errors:** `401` unauthenticated, `403` not an admin of any (or the requested) community

#### `PATCH /api/admin/join-requests/:id`
- **Middleware:** `requireAuth`, `requireCommunityAdmin` (for the community of membership `:id`)
- **Request Body:**
```json
{ "status": "approved" }
```
*(Allowed values: `"approved"` or `"declined"`)*
- **Response `200 OK`:** Updated `MembershipDto`
- **Errors:**
  - `400` — `{ "error": "Status must be 'approved' or 'declined'." }`
  - `401` — Not authenticated
  - `403` — Not an approved admin of this community
  - `404` — Join request not found
  - `409` — `{ "error": "This join request has already been decided." }`

#### `GET /api/notifications`
- **Middleware:** `requireAuth`
- **Response `200 OK`:** `NotificationDto[]` (newest first, for the logged-in user)

#### `PATCH /api/notifications/:id/read`
- **Middleware:** `requireAuth`
- **Response `200 OK`:** Updated `NotificationDto` (`isRead: true`)
- **Errors:** `401` unauthenticated, `404` notification not found (or doesn't belong to caller)
