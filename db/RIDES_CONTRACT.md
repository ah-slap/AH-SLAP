# Ah-Slap! — Sprint 3 Rides & Community Management Contract

All JSON payloads use `camelCase`. All `/api/communities/:id/rides*` endpoints require `requireAuth` and `requireApprovedMember`.

## Tables (`db/init.sql`)
- **`ride_posts`**: `id`, `community_id` (FK -> `communities`), `author_id` (FK -> `users`), `post_type` (`'request' | 'offer'`), `origin`, `destination`, `departure_time`, `seats_total`, `seats_available`, `status` (`'open' | 'matched' | 'cancelled'`), `notes`, `created_at`
- **`ride_responses`**: `id`, `post_id` (FK -> `ride_posts`), `responder_id` (FK -> `users`), `status` (`'accepted' | 'cancelled'`), `created_at`, `UNIQUE (post_id, responder_id)`

## Shared TypeScript Types (`server/src/types/ride.ts`)
- `RidePostType = 'request' | 'offer'`
- `RidePostStatus = 'open' | 'matched' | 'cancelled'`
- `RideResponseStatus = 'accepted' | 'cancelled'`
- `RidePostDto`: `{ id, communityId, authorId, authorName, postType, origin, destination, departureTime, seatsTotal, seatsAvailable, status, notes, createdAt, isAuthor, hasResponded }`
  - **Privacy rule:** Public feed responses never include `phone` or `email`.
- `ContactPersonDto`: `{ id, fullName, email, phone }`
- `RideContactDto`: `{ postId, author: ContactPersonDto, responders: ContactPersonDto[] }`

## Endpoints & Controller Exports

### Community Management (behind `requireAuth`, Pair A)
- `POST /api/communities` (`createCommunity` in `controllers/communitiesManage.ts`)
  - Body: `{ name, description?, code }`
  - Creates community and inserts caller as `role: 'admin'`, `status: 'approved'` in a single transaction.
  - Responses: `201 { community, role, adminCommunityIds }`, `400` validation error, `409` duplicate `name`/`code`.
- `DELETE /api/communities/:id/membership` (`leaveCommunity` in `controllers/communitiesManage.ts`)
  - Removes caller's membership unless caller is the sole approved admin of that community.
  - Responses: `200 { message, role, adminCommunityIds }`, `404` not a member, `409` sole approved admin cannot leave.

### Community Rides (behind `requireAuth` + `requireApprovedMember`, mounted at `/api/communities/:id/rides`)
- `GET /` → `listCommunityRides` (`controllers/ridesFeed.ts`, Pair B)
  - Query params: `?type=request|offer`, `?search=<text>`, `?from=<ISO>`, `?to=<ISO>`
  - Responses: `200 RidePostDto[]`, `403` not approved member.
- `GET /:postId` → `getCommunityRideById` (`controllers/ridesFeed.ts`, Pair B)
  - Responses: `200 RidePostDto`, `403`, `404`.
- `POST /` → `createCommunityRide` (`controllers/ridesCreate.ts`, Pair A)
  - Body: `{ postType, origin, destination, departureTime, seatsTotal?, notes? }`
  - Responses: `201 RidePostDto`, `400` invalid fields / past `departureTime` / invalid seats, `403`.
- `PATCH /:postId/cancel` → `cancelCommunityRide` (`controllers/ridesCreate.ts`, Pair A)
  - Author-only cancellation.
  - Responses: `200 RidePostDto`, `403` non-author, `404`, `409` already cancelled.
- `POST /:postId/respond` → `respondToRide` (`controllers/ridesRespond.ts`, Pair C)
  - Transactional seat lock (`SELECT ... FOR UPDATE`).
  - Responses: `201` / `200`, `400` self-respond, `403`, `404`, `409` full / duplicate / cancelled.
- `DELETE /:postId/respond` → `cancelRideResponse` (`controllers/ridesRespond.ts`, Pair C)
  - Cancels caller's response and restores seat.
  - Responses: `200`, `403`, `404`.
- `GET /:postId/contact` → `getRideContact` (`controllers/ridesContact.ts`, Pair C)
  - Exclusive to post author (when at least one accepted responder exists) and accepted responder(s).
  - Responses: `200 RideContactDto`, `403` bystander / not matched, `404`.
