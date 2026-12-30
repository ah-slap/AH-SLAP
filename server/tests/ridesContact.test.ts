import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';

interface TestUser {
  id: number;
  token: string;
  fullName: string;
  email: string;
  phone: string | null;
}

describe('GET /api/communities/:id/rides/:postId/contact (US 11)', () => {
  let comAId: number;
  let comBId: number;

  let author: TestUser;
  let responder1: TestUser;
  let responder2: TestUser;
  let cancelledResponder: TestUser;
  let bystander: TestUser;
  let unapprovedUser: TestUser;

  let multiSeatOfferPostId: number;
  let emptyRequestPostId: number;
  let cancelledPostId: number;
  let otherCommunityPostId: number;

  const createdUserIds: number[] = [];
  const createdPostIds: number[] = [];

  async function registerUser(
    label: string,
    fullName: string,
    phone?: string
  ): Promise<TestUser> {
    const uniqueEmail = `contact.${label}.${Date.now()}.${Math.floor(
      Math.random() * 100000
    )}@campus.technion.ac.il`;

    const payload: Record<string, string> = {
      fullName,
      email: uniqueEmail,
      password: 'password123',
    };
    if (phone !== undefined) {
      payload.phone = phone;
    }

    const res = await request(app).post('/api/users').send(payload);
    expect(res.status).toBe(201);

    createdUserIds.push(res.body.user.id);
    return {
      id: res.body.user.id,
      token: res.body.token,
      fullName: res.body.user.fullName,
      email: res.body.user.email,
      phone: res.body.user.phone,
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

  beforeAll(async () => {
    // 1. Look up seeded communities com_a and com_b
    const comARes = await pool.query<{ id: number }>(
      `SELECT id FROM communities WHERE name = 'com_a' LIMIT 1`
    );
    const comBRes = await pool.query<{ id: number }>(
      `SELECT id FROM communities WHERE name = 'com_b' LIMIT 1`
    );
    expect(comARes.rows.length).toBe(1);
    expect(comBRes.rows.length).toBe(1);
    comAId = comARes.rows[0].id;
    comBId = comBRes.rows[0].id;

    // 2. Register test users
    author = await registerUser('author', 'Ride Author', '050-1111111');
    responder1 = await registerUser('resp1', 'First Responder', '050-2222222');
    responder2 = await registerUser('resp2', 'No Phone Responder');
    cancelledResponder = await registerUser(
      'cancelled',
      'Cancelled Responder',
      '050-3333333'
    );
    bystander = await registerUser('bystander', 'Community Bystander', '050-4444444');
    unapprovedUser = await registerUser('unapproved', 'Outsider User', '050-5555555');

    // 3. Approve members in com_a (leave unapprovedUser unapproved)
    for (const u of [author, responder1, responder2, cancelledResponder, bystander]) {
      await approveMember(u.id, comAId);
    }

    // 4. Seed ride posts
    const multiSeatRes = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts
         (community_id, author_id, post_type, origin, destination, departure_time, seats_total, seats_available, status, notes)
       VALUES
         ($1, $2, 'offer', 'Technion', 'Tel Aviv', CURRENT_TIMESTAMP + INTERVAL '1 day', 3, 1, 'open', 'Multi-seat offer')
       RETURNING id`,
      [comAId, author.id]
    );
    multiSeatOfferPostId = multiSeatRes.rows[0].id;
    createdPostIds.push(multiSeatOfferPostId);

    const emptyReqRes = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts
         (community_id, author_id, post_type, origin, destination, departure_time, seats_total, seats_available, status, notes)
       VALUES
         ($1, $2, 'request', 'Haifa', 'Technion', CURRENT_TIMESTAMP + INTERVAL '2 days', 1, 1, 'open', 'No responders yet')
       RETURNING id`,
      [comAId, author.id]
    );
    emptyRequestPostId = emptyReqRes.rows[0].id;
    createdPostIds.push(emptyRequestPostId);

    const cancelledPostRes = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts
         (community_id, author_id, post_type, origin, destination, departure_time, seats_total, seats_available, status, notes)
       VALUES
         ($1, $2, 'offer', 'Technion', 'Jerusalem', CURRENT_TIMESTAMP + INTERVAL '3 days', 2, 1, 'cancelled', 'Cancelled ride')
       RETURNING id`,
      [comAId, author.id]
    );
    cancelledPostId = cancelledPostRes.rows[0].id;
    createdPostIds.push(cancelledPostId);

    const otherComRes = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts
         (community_id, author_id, post_type, origin, destination, departure_time, seats_total, seats_available, status, notes)
       VALUES
         ($1, $2, 'offer', 'Com B Origin', 'Com B Dest', CURRENT_TIMESTAMP + INTERVAL '4 days', 2, 2, 'open', 'Wrong community')
       RETURNING id`,
      [comBId, author.id]
    );
    otherCommunityPostId = otherComRes.rows[0].id;
    createdPostIds.push(otherCommunityPostId);

    // 5. Seed ride responses
    await pool.query(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, 'accepted')`,
      [multiSeatOfferPostId, responder1.id]
    );
    await pool.query(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, 'accepted')`,
      [multiSeatOfferPostId, responder2.id]
    );
    await pool.query(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, 'cancelled')`,
      [multiSeatOfferPostId, cancelledResponder.id]
    );
    await pool.query(
      `INSERT INTO ride_responses (post_id, responder_id, status)
       VALUES ($1, $2, 'accepted')`,
      [cancelledPostId, responder1.id]
    );
  });

  afterAll(async () => {
    if (createdPostIds.length > 0) {
      await pool.query('DELETE FROM ride_posts WHERE id = ANY($1::int[])', [
        createdPostIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(
        'DELETE FROM community_memberships WHERE user_id = ANY($1::int[])',
        [createdUserIds]
      );
      await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [
        createdUserIds,
      ]);
    }
    await pool.end();
  });

  it('returns 401 when called without authentication', async () => {
    const res = await request(app).get(
      `/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`
    );
    expect(res.status).toBe(401);
  });

  it('returns 403 when caller is not an approved member of the community', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${unapprovedUser.token}`);

    expect(res.status).toBe(403);
  });

  it('returns 400 for an invalid non-integer postId', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/abc/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(res.status).toBe(400);
  });

  it('returns 404 for a nonexistent ride post', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/999999/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 when the ride post belongs to a different community', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${otherCommunityPostId}/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(res.status).toBe(404);
  });

  it('allows the post author to view all accepted responders (excluding cancelled) on an open multi-seat offer', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      postId: multiSeatOfferPostId,
      author: {
        id: author.id,
        fullName: author.fullName,
        email: author.email,
        phone: author.phone,
      },
      responders: [
        {
          id: responder1.id,
          fullName: responder1.fullName,
          email: responder1.email,
          phone: responder1.phone,
        },
        {
          id: responder2.id,
          fullName: responder2.fullName,
          email: responder2.email,
          phone: null,
        },
      ],
    });
    expect(res.body.author.password_hash).toBeUndefined();
    expect(res.body.responders[0].password_hash).toBeUndefined();
  });

  it('allows an accepted responder to view the author and only themselves (never leaking other responders)', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${responder1.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      postId: multiSeatOfferPostId,
      author: {
        id: author.id,
        fullName: author.fullName,
        email: author.email,
        phone: author.phone,
      },
      responders: [
        {
          id: responder1.id,
          fullName: responder1.fullName,
          email: responder1.email,
          phone: responder1.phone,
        },
      ],
    });
  });

  it('preserves null phone for an accepted responder without a phone number', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${responder2.token}`);

    expect(res.status).toBe(200);
    expect(res.body.responders).toEqual([
      {
        id: responder2.id,
        fullName: responder2.fullName,
        email: responder2.email,
        phone: null,
      },
    ]);
  });

  it('returns 200 with an empty responders array when the author has 0 accepted responders', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${emptyRequestPostId}/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      postId: emptyRequestPostId,
      author: {
        id: author.id,
        fullName: author.fullName,
        email: author.email,
        phone: author.phone,
      },
      responders: [],
    });
  });

  it('returns 403 for an approved community bystander who did not respond', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${bystander.token}`);

    expect(res.status).toBe(403);
  });

  it('returns 403 for a former responder whose response status is cancelled', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${multiSeatOfferPostId}/contact`)
      .set('Authorization', `Bearer ${cancelledResponder.token}`);

    expect(res.status).toBe(403);
  });

  it('returns 409 for the author and accepted responder when the ride post is cancelled', async () => {
    const authorRes = await request(app)
      .get(`/api/communities/${comAId}/rides/${cancelledPostId}/contact`)
      .set('Authorization', `Bearer ${author.token}`);

    expect(authorRes.status).toBe(409);
    expect(authorRes.body).toEqual({
      error: 'This ride post has been cancelled.',
    });

    const responderRes = await request(app)
      .get(`/api/communities/${comAId}/rides/${cancelledPostId}/contact`)
      .set('Authorization', `Bearer ${responder1.token}`);

    expect(responderRes.status).toBe(409);
    expect(responderRes.body).toEqual({
      error: 'This ride post has been cancelled.',
    });
  });

  it('still returns 403 for a bystander on a cancelled ride post', async () => {
    const res = await request(app)
      .get(`/api/communities/${comAId}/rides/${cancelledPostId}/contact`)
      .set('Authorization', `Bearer ${bystander.token}`);

    expect(res.status).toBe(403);
  });

  it('enforces exclusive contact access across the full POST /respond -> provider approve -> GET /contact -> DELETE /respond -> re-request & approve HTTP lifecycle', async () => {
    // Seed a fresh 2-seat open offer so this lifecycle test is isolated from earlier fixtures
    const lifecyclePostRes = await pool.query<{ id: number }>(
      `INSERT INTO ride_posts
         (community_id, author_id, post_type, origin, destination, departure_time, seats_total, seats_available, status, notes)
       VALUES
         ($1, $2, 'offer', 'Technion', 'Herzliya', CURRENT_TIMESTAMP + INTERVAL '5 days', 2, 2, 'open', 'Lifecycle test offer')
       RETURNING id`,
      [comAId, author.id]
    );
    const lifecyclePostId = lifecyclePostRes.rows[0].id;
    createdPostIds.push(lifecyclePostId);

    const respondUrl = `/api/communities/${comAId}/rides/${lifecyclePostId}/respond`;
    const passengersUrl = `/api/communities/${comAId}/rides/${lifecyclePostId}/passengers`;
    const contactUrl = `/api/communities/${comAId}/rides/${lifecyclePostId}/contact`;

    // 1. Before anyone responds: author gets 200 with [], responder1 and bystander get 403
    const initialAuthorContact = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${author.token}`);
    expect(initialAuthorContact.status).toBe(200);
    expect(initialAuthorContact.body.responders).toEqual([]);

    const initialResponderContact = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(initialResponderContact.status).toBe(403);

    const initialBystanderContact = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${bystander.token}`);
    expect(initialBystanderContact.status).toBe(403);

    // 2. responder1 requests seat 1 of 2 -> status 'pending'; contact stays 403 until provider approves
    const resp1Join = await request(app)
      .post(respondUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1Join.status).toBe(201);
    expect(resp1Join.body.status).toBe('pending');
    expect(resp1Join.body.seatsAvailable).toBe(2);
    expect(resp1Join.body.postStatus).toBe('open');

    const resp1WhilePending = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1WhilePending.status).toBe(403);

    // Provider approves responder1 -> seat decrements to 1, contact opens for author & responder1
    const resp1Approve = await request(app)
      .patch(`${passengersUrl}/${resp1Join.body.id}`)
      .set('Authorization', `Bearer ${author.token}`)
      .send({ decision: 'approve' });
    expect(resp1Approve.status).toBe(200);
    expect(resp1Approve.body.seatsAvailable).toBe(1);
    expect(resp1Approve.body.postStatus).toBe('open');

    const authorAfterOne = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${author.token}`);
    expect(authorAfterOne.status).toBe(200);
    expect(authorAfterOne.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder1.id,
    ]);

    const resp1AfterJoin = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1AfterJoin.status).toBe(200);
    expect(resp1AfterJoin.body.author.id).toBe(author.id);
    expect(resp1AfterJoin.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder1.id,
    ]);

    const bystanderAfterJoin = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${bystander.token}`);
    expect(bystanderAfterJoin.status).toBe(403);

    // 3. responder2 requests and is approved for seat 2 of 2 (post becomes 'matched') -> author sees both, each responder sees only themselves
    const resp2Join = await request(app)
      .post(respondUrl)
      .set('Authorization', `Bearer ${responder2.token}`);
    expect(resp2Join.status).toBe(201);
    expect(resp2Join.body.status).toBe('pending');

    const resp2Approve = await request(app)
      .patch(`${passengersUrl}/${resp2Join.body.id}`)
      .set('Authorization', `Bearer ${author.token}`)
      .send({ decision: 'approve' });
    expect(resp2Approve.status).toBe(200);
    expect(resp2Approve.body.seatsAvailable).toBe(0);
    expect(resp2Approve.body.postStatus).toBe('matched');

    const authorAfterTwo = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${author.token}`);
    expect(authorAfterTwo.status).toBe(200);
    expect(authorAfterTwo.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder1.id,
      responder2.id,
    ]);

    const resp2AfterJoin = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder2.token}`);
    expect(resp2AfterJoin.status).toBe(200);
    expect(resp2AfterJoin.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder2.id,
    ]);

    // 4. responder1 cancels via DELETE /respond -> responder1 immediately loses contact access (403)
    const resp1Cancel = await request(app)
      .delete(respondUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1Cancel.status).toBe(200);
    expect(resp1Cancel.body.status).toBe('cancelled');
    expect(resp1Cancel.body.seatsAvailable).toBe(1);
    expect(resp1Cancel.body.postStatus).toBe('open');

    const resp1AfterCancel = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1AfterCancel.status).toBe(403);

    const authorAfterCancel = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${author.token}`);
    expect(authorAfterCancel.status).toBe(200);
    expect(authorAfterCancel.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder2.id,
    ]);

    // 5. responder1 re-requests and is approved -> contact access is restored (200)
    const resp1Rejoin = await request(app)
      .post(respondUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1Rejoin.status).toBe(201);
    expect(resp1Rejoin.body.status).toBe('pending');

    const resp1ReApprove = await request(app)
      .patch(`${passengersUrl}/${resp1Rejoin.body.id}`)
      .set('Authorization', `Bearer ${author.token}`)
      .send({ decision: 'approve' });
    expect(resp1ReApprove.status).toBe(200);
    expect(resp1ReApprove.body.status).toBe('accepted');

    const resp1AfterRejoin = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder1.token}`);
    expect(resp1AfterRejoin.status).toBe(200);
    expect(resp1AfterRejoin.body.author.id).toBe(author.id);
    expect(resp1AfterRejoin.body.responders.map((r: { id: number }) => r.id)).toEqual([
      responder1.id,
    ]);

    // 6. Provider removes responder2 -> responder2 immediately loses contact access (403)
    const resp2Remove = await request(app)
      .delete(`${passengersUrl}/${resp2Join.body.id}`)
      .set('Authorization', `Bearer ${author.token}`);
    expect(resp2Remove.status).toBe(200);
    expect(resp2Remove.body.status).toBe('removed');

    const resp2AfterRemoval = await request(app)
      .get(contactUrl)
      .set('Authorization', `Bearer ${responder2.token}`);
    expect(resp2AfterRemoval.status).toBe(403);
  });
});
