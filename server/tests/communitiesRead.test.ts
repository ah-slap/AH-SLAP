import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';
import { CommunityDto } from '../src/types/community';

describe('Communities read endpoints (GET /api/communities & GET /api/communities/:id)', () => {
  let userToken: string;
  let adminToken: string;
  let testUserId: number;
  let comAId: number;
  let comBId: number;
  let createdMembershipId: number | undefined;

  beforeAll(async () => {
    // 1. Register a fresh regular user so tests are repeatable across runs
    const uniqueEmail = `read.test.${Date.now()}.${Math.floor(Math.random() * 10000)}@campus.technion.ac.il`;

    const registerRes = await request(app).post('/api/users').send({
      fullName: 'Read Test User',
      email: uniqueEmail,
      phone: '050-2223344',
      password: 'password123',
    });

    expect(registerRes.status).toBe(201);
    userToken = registerRes.body.token;
    testUserId = registerRes.body.user.id;

    // 2. Log in as the seeded Test Admin (approved admin of com_a, not in com_b)
    const adminLoginRes = await request(app).post('/api/users/login').send({
      email: 'testa@campus.technion.ac.il',
      password: 'admin123',
    });

    expect(adminLoginRes.status).toBe(200);
    adminToken = adminLoginRes.body.token;

    // 3. Look up seeded community IDs
    const comRes = await pool.query<{ id: number; name: string }>(
      `SELECT id, name FROM communities WHERE name IN ('com_a', 'com_b')`
    );
    const comA = comRes.rows.find((row) => row.name === 'com_a');
    const comB = comRes.rows.find((row) => row.name === 'com_b');

    expect(comA).toBeDefined();
    expect(comB).toBeDefined();
    comAId = comA!.id;
    comBId = comB!.id;
  });

  afterAll(async () => {
    // Clean up only the rows created by this test suite, then close the DB pool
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

  describe('GET /api/communities', () => {
    it('returns 401 when called without authentication', async () => {
      const res = await request(app).get('/api/communities');
      expect(res.status).toBe(401);
    });

    it('returns seeded communities with membershipStatus "none" for a new user', async () => {
      const res = await request(app)
        .get('/api/communities')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);

      const communities = res.body as CommunityDto[];
      const comA = communities.find((c) => c.id === comAId);
      const comB = communities.find((c) => c.id === comBId);

      expect(comA).toBeDefined();
      expect(comA?.name).toBe('com_a');
      expect(comA?.code).toBeNull();
      expect(comA?.membershipStatus).toBe('none');
      expect(comA?.membershipRole).toBeNull();

      expect(comB).toBeDefined();
      expect(comB?.name).toBe('com_b');
      expect(comB?.code).toBeNull();
      expect(comB?.membershipStatus).toBe('none');
      expect(comB?.membershipRole).toBeNull();
    });

    it('returns per-community admin status for Test Admin (approved admin in com_a, none in com_b)', async () => {
      const res = await request(app)
        .get('/api/communities')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);

      const communities = res.body as CommunityDto[];
      const comA = communities.find((c) => c.id === comAId);
      const comB = communities.find((c) => c.id === comBId);

      expect(comA?.membershipStatus).toBe('approved');
      expect(comA?.membershipRole).toBe('admin');
      expect(comA?.code).toBe('code_a');

      expect(comB?.membershipStatus).toBe('none');
      expect(comB?.membershipRole).toBeNull();
      expect(comB?.code).toBeNull();
    });

    it('reflects "pending" status for com_a after the user submits a join request', async () => {
      const joinRes = await request(app)
        .post(`/api/communities/${comAId}/join`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(joinRes.status).toBe(201);
      createdMembershipId = joinRes.body.id;

      const listRes = await request(app)
        .get('/api/communities')
        .set('Authorization', `Bearer ${userToken}`);

      expect(listRes.status).toBe(200);

      const communities = listRes.body as CommunityDto[];
      const comA = communities.find((c) => c.id === comAId);
      const comB = communities.find((c) => c.id === comBId);

      expect(comA?.membershipStatus).toBe('pending');
      expect(comA?.membershipRole).toBe('member');
      expect(comB?.membershipStatus).toBe('none');
    });
  });

  describe('GET /api/communities/:id (requireApprovedMember RBAC)', () => {
    it('returns 401 when called without authentication', async () => {
      const res = await request(app).get(`/api/communities/${comAId}`);
      expect(res.status).toBe(401);
    });

    it('returns 400 for a non-integer community ID', async () => {
      const res = await request(app)
        .get('/api/communities/abc')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(400);
    });

    it('returns 404 for a non-existent community ID', async () => {
      const res = await request(app)
        .get('/api/communities/999999')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(404);
    });

    it('returns 403 for a user whose membership is still pending or non-existent', async () => {
      const pendingRes = await request(app)
        .get(`/api/communities/${comAId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(pendingRes.status).toBe(403);

      const nonMemberRes = await request(app)
        .get(`/api/communities/${comBId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(nonMemberRes.status).toBe(403);
    });

    it('returns 200 with CommunityDto including code for an approved admin (Test Admin on com_a)', async () => {
      const res = await request(app)
        .get(`/api/communities/${comAId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comAId);
      expect(res.body.name).toBe('com_a');
      expect(res.body.code).toBe('code_a');
      expect(res.body.membershipStatus).toBe('approved');
      expect(res.body.membershipRole).toBe('admin');
    });

    it('hides code (returns null) for an approved non-admin member on GET /api/communities/:id', async () => {
      await pool.query(
        `UPDATE community_memberships SET status = 'approved' WHERE user_id = $1 AND community_id = $2`,
        [testUserId, comAId]
      );

      const res = await request(app)
        .get(`/api/communities/${comAId}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comAId);
      expect(res.body.membershipStatus).toBe('approved');
      expect(res.body.membershipRole).toBe('member');
      expect(res.body.code).toBeNull();
    });
  });
});
