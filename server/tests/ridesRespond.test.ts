import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';

interface TestUser {
  id: number;
  token: string;
  fullName: string;
}

describe('Ride Responses API (POST & DELETE /api/communities/:id/rides/:postId/respond)', () => {
  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  let com1Id: number;
  let com2Id: number;

  let author: TestUser;
  let responder1: TestUser;
  let responder2: TestUser;
  let unapprovedUser: TestUser;

  const createdUserIds: number[] = [];
  const createdCommunityIds: number[] = [];

  async function registerTestUser(label: string): Promise<TestUser> {
    const fullName = `${label} ${uniqueSuffix}`;
    const email = `rides.${label.toLowerCase()}.${uniqueSuffix}@campus.technion.ac.il`;

    const res = await request(app).post('/api/users').send({
      fullName,
      email,
      phone: '050-1234567',
      password: 'password123',
    });

    expect(res.status).toBe(201);
    createdUserIds.push(res.body.user.id);
    return {
      id: res.body.user.id,
      token: res.body.token,
      fullName,
    };
  }

  async function approveMember(userId: number, communityId: number): Promise<void> {
    await pool.query(
      `INSERT INTO community_memberships (user_id, community_id, role, status)
       VALUES ($1, $2, 'member', 'approved')
       ON CONFLICT (user_id, community_id) DO UPDATE SET status = 'approved'`,
      [userId, communityId]
    );
  }

  async function insertRidePost(params: {
    communityId: number;
    authorId: number;
    postType: 'request' | 'offer';
    origin?: string;
    destination?: string;
    seatsTotal?: number;
    seatsAvailable?: number;
    status?: 'open' | 'matched' | 'cancelled';
  }): Promise<number> {
    const seatsTotal = params.seatsTotal ?? 1;
    const seatsAvailable = params.seatsAvailable ?? seatsTotal;
    const res = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts (
         community_id, author_id, post_type, origin, destination,
         departure_time, seats_total, seats_available, status, notes
       )
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '2 hours', $6, $7, $8, 'test note')
       RETURNING id`,
      [
        params.communityId,
        params.authorId,
        params.postType,
        params.origin ?? 'Technion Gate',
        params.destination ?? 'Tel Aviv Azrieli',
        seatsTotal,
        seatsAvailable,
        params.status ?? 'open',
      ]
    );
    return res.rows[0].id;
  }

  beforeAll(async () => {
    // 1. Create isolated test communities so we never pollute seeded data
    const c1 = await pool.query<{ id: number }>(
      `INSERT INTO communities (name, description, code)
       VALUES ($1, 'Test community 1', $2)
       RETURNING id`,
      [`rides_c1_${uniqueSuffix}`, `rc1_${uniqueSuffix}`]
    );
    const c2 = await pool.query<{ id: number }>(
      `INSERT INTO communities (name, description, code)
       VALUES ($1, 'Test community 2', $2)
       RETURNING id`,
      [`rides_c2_${uniqueSuffix}`, `rc2_${uniqueSuffix}`]
    );
    com1Id = c1.rows[0].id;
    com2Id = c2.rows[0].id;
    createdCommunityIds.push(com1Id, com2Id);

    // 2. Register test users
    author = await registerTestUser('Author');
    responder1 = await registerTestUser('Responder1');
    responder2 = await registerTestUser('Responder2');
    unapprovedUser = await registerTestUser('Outsider');

    // 3. Approve memberships in com1 (and author in com2); leave unapprovedUser as pending in com1
    await approveMember(author.id, com1Id);
    await approveMember(author.id, com2Id);
    await approveMember(responder1.id, com1Id);
    await approveMember(responder2.id, com1Id);
    await pool.query(
      `INSERT INTO community_memberships (user_id, community_id, role, status)
       VALUES ($1, $2, 'member', 'pending')`,
      [unapprovedUser.id, com1Id]
    );
  });

  afterAll(async () => {
    try {
      if (createdUserIds.length > 0) {
        await pool.query('DELETE FROM notifications WHERE user_id = ANY($1::int[])', [
          createdUserIds,
        ]);
      }
      if (createdCommunityIds.length > 0) {
        // Cascades to ride_posts, ride_responses, and community_memberships
        await pool.query('DELETE FROM communities WHERE id = ANY($1::int[])', [
          createdCommunityIds,
        ]);
      }
      if (createdUserIds.length > 0) {
        await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [createdUserIds]);
      }
    } finally {
      await pool.end();
    }
  });

  describe('Auth, RBAC, and input validation', () => {
    it('returns 401 when unauthenticated', async () => {
      const postRes = await request(app).post(`/api/communities/${com1Id}/rides/1/respond`);
      const delRes = await request(app).delete(`/api/communities/${com1Id}/rides/1/respond`);

      expect(postRes.status).toBe(401);
      expect(delRes.status).toBe(401);
    });

    it('returns 403 for a user who is not an approved member of the community', async () => {
      const postId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
      });

      const postRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${postId}/respond`)
        .set('Authorization', `Bearer ${unapprovedUser.token}`);

      const delRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${postId}/respond`)
        .set('Authorization', `Bearer ${unapprovedUser.token}`);

      expect(postRes.status).toBe(403);
      expect(delRes.status).toBe(403);
    });

    it('returns 400 for an invalid :postId on POST and DELETE', async () => {
      const postRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/not-a-number/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      const delRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/0/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(postRes.status).toBe(400);
      expect(delRes.status).toBe(400);
    });

    it('returns 400 when the author attempts to respond to their own post', async () => {
      const postId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'request',
      });

      const res = await request(app)
        .post(`/api/communities/${com1Id}/rides/${postId}/respond`)
        .set('Authorization', `Bearer ${author.token}`);

      expect(res.status).toBe(400);
    });

    it('returns 404 for a nonexistent post or a post from a different community', async () => {
      const otherCommunityPostId = await insertRidePost({
        communityId: com2Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
      });

      const missingPostRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/99999999/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      const wrongCommunityPostRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${otherCommunityPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      const wrongCommunityDelRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${otherCommunityPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(missingPostRes.status).toBe(404);
      expect(wrongCommunityPostRes.status).toBe(404);
      expect(wrongCommunityDelRes.status).toBe(404);
    });
  });

  describe('Happy paths, conflicts, and notifications', () => {
    it('returns 201 on a ride request, marks it matched, notifies author, and rejects a second responder with 409', async () => {
      const requestPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'request',
        origin: 'Haifa Hof HaCarmel',
        destination: 'Herzliya',
      });

      const res1 = await request(app)
        .post(`/api/communities/${com1Id}/rides/${requestPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(res1.status).toBe(201);
      expect(res1.body.postId).toBe(requestPostId);
      expect(res1.body.responderId).toBe(responder1.id);
      expect(res1.body.status).toBe('accepted');
      expect(res1.body.postStatus).toBe('matched');

      // Verify author received an unread 'general' notification
      const notifRes = await pool.query<{ type: string; is_read: boolean; message: string }>(
        `SELECT type, is_read, message
         FROM notifications
         WHERE user_id = $1 AND type = 'general' AND message LIKE '%Haifa Hof HaCarmel%'`,
        [author.id]
      );
      expect(notifRes.rows.length).toBeGreaterThanOrEqual(1);
      expect(notifRes.rows[0].is_read).toBe(false);

      // A second responder gets 409 because the request is already matched
      const res2 = await request(app)
        .post(`/api/communities/${com1Id}/rides/${requestPostId}/respond`)
        .set('Authorization', `Bearer ${responder2.token}`);
      expect(res2.status).toBe(409);
    });

    it('queues pending seat requests on a multi-seat offer, rejects duplicate pending requests with 409, and decrements seats only upon provider approval', async () => {
      const offerPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
        seatsAvailable: 2,
      });

      // First passenger requests a seat -> pending, seatsAvailable still 2
      const firstRequest = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(firstRequest.status).toBe(201);
      expect(firstRequest.body.status).toBe('pending');
      expect(firstRequest.body.seatsAvailable).toBe(2);
      expect(firstRequest.body.postStatus).toBe('open');

      // Duplicate request by same user -> 409
      const duplicateRequest = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(duplicateRequest.status).toBe(409);

      // Second passenger requests a seat -> also pending, seatsAvailable still 2
      const secondRequest = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder2.token}`);

      expect(secondRequest.status).toBe(201);
      expect(secondRequest.body.status).toBe('pending');
      expect(secondRequest.body.seatsAvailable).toBe(2);
      expect(secondRequest.body.postStatus).toBe('open');

      // Non-author cannot list or approve passengers -> 403
      const forbiddenList = await request(app)
        .get(`/api/communities/${com1Id}/rides/${offerPostId}/passengers`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(forbiddenList.status).toBe(403);

      const forbiddenApprove = await request(app)
        .patch(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${firstRequest.body.id}`)
        .set('Authorization', `Bearer ${responder1.token}`)
        .send({ decision: 'approve' });
      expect(forbiddenApprove.status).toBe(403);

      // Provider lists passengers -> sees both pending requests
      const listRes = await request(app)
        .get(`/api/communities/${com1Id}/rides/${offerPostId}/passengers`)
        .set('Authorization', `Bearer ${author.token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.passengers).toHaveLength(2);
      expect(listRes.body.passengers.map((p: { status: string }) => p.status)).toEqual([
        'pending',
        'pending',
      ]);

      // Provider approves first passenger -> 1 seat left, still open
      const approveFirst = await request(app)
        .patch(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${firstRequest.body.id}`)
        .set('Authorization', `Bearer ${author.token}`)
        .send({ decision: 'approve' });
      expect(approveFirst.status).toBe(200);
      expect(approveFirst.body.status).toBe('accepted');
      expect(approveFirst.body.seatsAvailable).toBe(1);
      expect(approveFirst.body.postStatus).toBe('open');
      expect(approveFirst.body.pendingCount).toBe(1);
      expect(approveFirst.body.acceptedCount).toBe(1);

      // Provider approves second passenger -> 0 seats left, post becomes matched
      const approveSecond = await request(app)
        .patch(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${secondRequest.body.id}`)
        .set('Authorization', `Bearer ${author.token}`)
        .send({ decision: 'approve' });
      expect(approveSecond.status).toBe(200);
      expect(approveSecond.body.status).toBe('accepted');
      expect(approveSecond.body.seatsAvailable).toBe(0);
      expect(approveSecond.body.postStatus).toBe('matched');
      expect(approveSecond.body.pendingCount).toBe(0);
      expect(approveSecond.body.acceptedCount).toBe(2);

      // Provider removes first passenger -> seat restored (1), post reopened ('open')
      const removeFirst = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${firstRequest.body.id}`)
        .set('Authorization', `Bearer ${author.token}`);
      expect(removeFirst.status).toBe(200);
      expect(removeFirst.body.status).toBe('removed');
      expect(removeFirst.body.seatsAvailable).toBe(1);
      expect(removeFirst.body.postStatus).toBe('open');
      expect(removeFirst.body.acceptedCount).toBe(1);

      // Removed passenger cannot immediately re-request -> 409
      const reRequestRemoved = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(reRequestRemoved.status).toBe(409);
    });

    it('allows provider to decline a pending passenger without changing available seats', async () => {
      const offerPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
        seatsAvailable: 2,
      });

      const reqRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(reqRes.status).toBe(201);

      const declineRes = await request(app)
        .patch(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${reqRes.body.id}`)
        .set('Authorization', `Bearer ${author.token}`)
        .send({ decision: 'decline' });

      expect(declineRes.status).toBe(200);
      expect(declineRes.body.status).toBe('declined');
      expect(declineRes.body.seatsAvailable).toBe(2);
      expect(declineRes.body.postStatus).toBe('open');
      expect(declineRes.body.pendingCount).toBe(0);
      expect(declineRes.body.acceptedCount).toBe(0);
    });

    it('returns 409 on POST and DELETE when the ride post is cancelled', async () => {
      const cancelledPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
        status: 'cancelled',
      });

      const postRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${cancelledPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      const delRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${cancelledPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(postRes.status).toBe(409);
      expect(delRes.status).toBe(409);
    });
  });

  describe('DELETE /respond lifecycle and re-respond after cancel', () => {
    it('returns 404 when cancelling without an active response', async () => {
      const offerPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 2,
      });

      const res = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(res.status).toBe(404);
    });

    it('cancels pending and accepted responses, restores seat when accepted, and allows re-requesting after self-cancel', async () => {
      const offerPostId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 1,
        seatsAvailable: 1,
      });

      // 1. Request the single seat -> pending (1 seat still available)
      const reqRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(reqRes.status).toBe(201);
      expect(reqRes.body.status).toBe('pending');
      expect(reqRes.body.seatsAvailable).toBe(1);
      expect(reqRes.body.postStatus).toBe('open');

      // 2. Cancel while pending -> seat stays 1, status becomes cancelled
      const cancelPendingRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(cancelPendingRes.status).toBe(200);
      expect(cancelPendingRes.body.status).toBe('cancelled');
      expect(cancelPendingRes.body.seatsAvailable).toBe(1);
      expect(cancelPendingRes.body.postStatus).toBe('open');

      // 3. Re-request after self-cancel -> pending again, then provider approves -> matched (0 seats)
      const reReqRes = await request(app)
        .post(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(reReqRes.status).toBe(201);
      expect(reReqRes.body.status).toBe('pending');

      const approveRes = await request(app)
        .patch(`/api/communities/${com1Id}/rides/${offerPostId}/passengers/${reReqRes.body.id}`)
        .set('Authorization', `Bearer ${author.token}`)
        .send({ decision: 'approve' });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.status).toBe('accepted');
      expect(approveRes.body.seatsAvailable).toBe(0);
      expect(approveRes.body.postStatus).toBe('matched');

      // 4. Cancel accepted response -> status becomes 'cancelled', seat restored, post reopened
      const cancelRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.status).toBe('cancelled');
      expect(cancelRes.body.seatsAvailable).toBe(1);
      expect(cancelRes.body.postStatus).toBe('open');

      // 5. Cancelling a second time returns 404 (no longer active)
      const secondCancelRes = await request(app)
        .delete(`/api/communities/${com1Id}/rides/${offerPostId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      expect(secondCancelRes.status).toBe(404);
    });
  });

  describe('Concurrency (transactional seat lock on approval)', () => {
    it('allows only one passenger approval to claim the last seat under parallel requests (one 200, one 409)', async () => {
      const lastSeatOfferId = await insertRidePost({
        communityId: com1Id,
        authorId: author.id,
        postType: 'offer',
        seatsTotal: 1,
        seatsAvailable: 1,
      });

      const reqA = await request(app)
        .post(`/api/communities/${com1Id}/rides/${lastSeatOfferId}/respond`)
        .set('Authorization', `Bearer ${responder1.token}`);
      const reqB = await request(app)
        .post(`/api/communities/${com1Id}/rides/${lastSeatOfferId}/respond`)
        .set('Authorization', `Bearer ${responder2.token}`);
      expect(reqA.status).toBe(201);
      expect(reqB.status).toBe(201);

      const [resA, resB] = await Promise.all([
        request(app)
          .patch(`/api/communities/${com1Id}/rides/${lastSeatOfferId}/passengers/${reqA.body.id}`)
          .set('Authorization', `Bearer ${author.token}`)
          .send({ decision: 'approve' }),
        request(app)
          .patch(`/api/communities/${com1Id}/rides/${lastSeatOfferId}/passengers/${reqB.body.id}`)
          .set('Authorization', `Bearer ${author.token}`)
          .send({ decision: 'approve' }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      // Verify DB consistency: 0 seats left, matched status, exactly 1 accepted response
      const postCheck = await pool.query<{ seats_available: number; status: string }>(
        'SELECT seats_available, status FROM ride_posts WHERE id = $1',
        [lastSeatOfferId]
      );
      expect(postCheck.rows[0].seats_available).toBe(0);
      expect(postCheck.rows[0].status).toBe('matched');

      const responsesCheck = await pool.query<{ count: string }>(
        `SELECT COUNT(*) AS count
         FROM ride_responses
         WHERE post_id = $1 AND status = 'accepted'`,
        [lastSeatOfferId]
      );
      expect(Number(responsesCheck.rows[0].count)).toBe(1);
    });
  });
});
