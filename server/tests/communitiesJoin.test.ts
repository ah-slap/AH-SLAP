import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';

describe('POST /api/communities/:id/join (COM7)', () => {
  let authToken: string;
  let testUserId: number;
  let comAId: number;
  let createdMembershipId: number;

  beforeAll(async () => {
    // 1. Register a fresh test user so the suite is repeatable across runs
    const uniqueEmail = `join.test.${Date.now()}.${Math.floor(Math.random() * 10000)}@campus.technion.ac.il`;

    const registerRes = await request(app).post('/api/users').send({
      fullName: 'Join Test User',
      email: uniqueEmail,
      phone: '050-1112233',
      password: 'password123',
    });

    expect(registerRes.status).toBe(201);
    authToken = registerRes.body.token;
    testUserId = registerRes.body.user.id;

    // 2. Look up the seeded com_a community ID
    const comRes = await pool.query<{ id: number }>(
      `SELECT id FROM communities WHERE name = 'com_a' OR code = 'com_a' LIMIT 1`
    );
    expect(comRes.rows.length).toBe(1);
    comAId = comRes.rows[0].id;
  });

  afterAll(async () => {
    // Clean up test rows so we don't pollute the DB, then close the pool
    if (createdMembershipId) {
      await pool.query('DELETE FROM notifications WHERE membership_id = $1', [
        createdMembershipId,
      ]);
    }
    if (testUserId) {
      await pool.query('DELETE FROM community_memberships WHERE user_id = $1', [
        testUserId,
      ]);
      await pool.query('DELETE FROM users WHERE id = $1', [testUserId]);
    }
    await pool.end();
  });

  it('returns 401 when called without authentication', async () => {
    const res = await request(app).post(`/api/communities/${comAId}/join`);
    expect(res.status).toBe(401);
  });

  it('returns 201 with pending membership when authenticated user joins com_a', async () => {
    const res = await request(app)
      .post(`/api/communities/${comAId}/join`)
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(201);
    expect(res.body.userId).toBe(testUserId);
    expect(res.body.communityId).toBe(comAId);
    expect(res.body.status).toBe('pending');
    expect(res.body.role).toBe('member');
    expect(typeof res.body.id).toBe('number');

    createdMembershipId = res.body.id;
  });

  it('creates an unread join_request notification for Test Admin in the DB', async () => {
    const notifRes = await pool.query<{
      id: number;
      type: string;
      is_read: boolean;
      membership_id: number;
      message: string;
    }>(
      `SELECT n.id, n.type, n.is_read, n.membership_id, n.message
       FROM notifications n
       JOIN users u ON u.id = n.user_id
       WHERE u.email = 'testa@campus.technion.ac.il'
         AND n.membership_id = $1`,
      [createdMembershipId]
    );

    expect(notifRes.rows.length).toBe(1);
    expect(notifRes.rows[0].type).toBe('join_request');
    expect(notifRes.rows[0].is_read).toBe(false);
    expect(notifRes.rows[0].membership_id).toBe(createdMembershipId);
  });

  it('returns 409 Conflict when requesting to join the same community twice', async () => {
    const res = await request(app)
      .post(`/api/communities/${comAId}/join`)
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'You already have a pending request to join this community.'
    );
  });

  it('allows a declined user to re-apply, resetting status to pending and re-notifying Test Admin', async () => {
    // Arrange: simulate Test Admin declining the user and marking the old alert as read
    await pool.query(
      `UPDATE community_memberships SET status = 'declined' WHERE id = $1`,
      [createdMembershipId]
    );
    await pool.query(
      `UPDATE notifications SET is_read = TRUE WHERE membership_id = $1 AND type = 'join_request'`,
      [createdMembershipId]
    );

    // Act: declined user submits a join request again
    const res = await request(app)
      .post(`/api/communities/${comAId}/join`)
      .set('Authorization', `Bearer ${authToken}`);

    // Assert HTTP: 201 Created, same membership row ID, status reset to 'pending'
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(createdMembershipId);
    expect(res.body.status).toBe('pending');

    // Assert DB: Test Admin received a fresh unread join_request notification
    const unreadNotifRes = await pool.query<{ id: number }>(
      `SELECT n.id
       FROM notifications n
       JOIN users u ON u.id = n.user_id
       WHERE u.email = 'testa@campus.technion.ac.il'
         AND n.membership_id = $1
         AND n.type = 'join_request'
         AND n.is_read = FALSE`,
      [createdMembershipId]
    );
    expect(unreadNotifRes.rows.length).toBe(1);
  });

  it('returns 409 Conflict when an already approved member tries to join again', async () => {
    // Arrange: simulate the user being an approved member of com_a
    await pool.query(
      `UPDATE community_memberships SET status = 'approved' WHERE id = $1`,
      [createdMembershipId]
    );

    // Act: approved member tries to join again
    const res = await request(app)
      .post(`/api/communities/${comAId}/join`)
      .set('Authorization', `Bearer ${authToken}`);

    // Assert: blocked with 409 and member-specific message
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('You are already a member of this community.');
  });

  it('returns 400 for a non-integer community ID', async () => {
    const res = await request(app)
      .post('/api/communities/abc/join')
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(400);
  });

  it('returns 404 for a non-existent community ID', async () => {
    const res = await request(app)
      .post('/api/communities/999999/join')
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(404);
  });
});