import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';

describe('Community management: POST /api/communities & DELETE /api/communities/:id/membership', () => {
  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const communityName = `Manage Test Community ${uniqueSuffix}`;

  let user1Token: string;
  let user1Id: number;
  let user2Token: string;
  let user2Id: number;
  let createdCommunityId: number;

  const createdCommunityIds: number[] = [];
  const createdUserIds: number[] = [];

  beforeAll(async () => {
    const res1 = await request(app).post('/api/users').send({
      fullName: 'Manage Admin One',
      email: `manage.u1.${uniqueSuffix}@campus.technion.ac.il`,
      phone: '050-2221111',
      password: 'password123',
    });
    expect(res1.status).toBe(201);
    user1Token = res1.body.token;
    user1Id = res1.body.user.id;
    createdUserIds.push(user1Id);

    const res2 = await request(app).post('/api/users').send({
      fullName: 'Manage Member Two',
      email: `manage.u2.${uniqueSuffix}@campus.technion.ac.il`,
      phone: '050-2222222',
      password: 'password123',
    });
    expect(res2.status).toBe(201);
    user2Token = res2.body.token;
    user2Id = res2.body.user.id;
    createdUserIds.push(user2Id);
  });

  afterAll(async () => {
    if (createdCommunityIds.length > 0) {
      await pool.query('DELETE FROM communities WHERE id = ANY($1::int[])', [
        createdCommunityIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [
        createdUserIds,
      ]);
    }
    await pool.end();
  });

  describe('POST /api/communities', () => {
    it('returns 401 without authentication', async () => {
      const res = await request(app).post('/api/communities').send({
        name: communityName,
      });
      expect(res.status).toBe(401);
    });

    it('returns 400 when name is missing or blank', async () => {
      const res = await request(app)
        .post('/api/communities')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ name: '   ' });

      expect(res.status).toBe(400);
    });

    it('returns 201, auto-generates an access code, and makes creator an approved admin', async () => {
      const res = await request(app)
        .post('/api/communities')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({
          name: communityName,
          description: 'Test community description',
        });

      expect(res.status).toBe(201);
      expect(res.body.community.name).toBe(communityName);
      expect(typeof res.body.community.code).toBe('string');
      expect(res.body.community.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(res.body.community.description).toBe('Test community description');
      expect(res.body.community.membershipStatus).toBe('approved');
      expect(res.body.community.membershipRole).toBe('admin');
      expect(res.body.role).toBe('admin');
      expect(res.body.adminCommunityIds).toContain(res.body.community.id);

      createdCommunityId = res.body.community.id;
      createdCommunityIds.push(createdCommunityId);

      // Verify membership row in DB
      const membershipRes = await pool.query<{ role: string; status: string }>(
        `SELECT role, status
         FROM community_memberships
         WHERE user_id = $1 AND community_id = $2`,
        [user1Id, createdCommunityId]
      );
      expect(membershipRes.rows).toEqual([{ role: 'admin', status: 'approved' }]);
    });

    it('returns 409 on duplicate community name', async () => {
      const res = await request(app)
        .post('/api/communities')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({
          name: communityName,
        });

      expect(res.status).toBe(409);
    });

    it('ignores client-supplied code and generates a unique access code automatically', async () => {
      const res = await request(app)
        .post('/api/communities')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({
          name: `${communityName} AutoCode`,
          code: 'MANUAL-CODE',
        });

      expect(res.status).toBe(201);
      expect(res.body.community.code).not.toBe('MANUAL-CODE');
      expect(res.body.community.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      // Clean up immediately so user1 remains admin of only createdCommunityId for leave tests
      await pool.query('DELETE FROM communities WHERE id = $1', [res.body.community.id]);
    });
  });

  describe('DELETE /api/communities/:id/membership', () => {
    it('returns 401 without authentication', async () => {
      const res = await request(app).delete(
        `/api/communities/${createdCommunityId}/membership`
      );
      expect(res.status).toBe(401);
    });

    it('returns 400 for an invalid community ID', async () => {
      const res = await request(app)
        .delete('/api/communities/abc/membership')
        .set('Authorization', `Bearer ${user1Token}`);
      expect(res.status).toBe(400);
    });

    it('returns 404 when leaving a community the user is not a member of', async () => {
      const res = await request(app)
        .delete(`/api/communities/${createdCommunityId}/membership`)
        .set('Authorization', `Bearer ${user2Token}`);
      expect(res.status).toBe(404);
    });

    it('returns 200 when a regular approved member leaves the community', async () => {
      await pool.query(
        `INSERT INTO community_memberships (user_id, community_id, role, status)
         VALUES ($1, $2, 'member', 'approved')`,
        [user2Id, createdCommunityId]
      );

      const res = await request(app)
        .delete(`/api/communities/${createdCommunityId}/membership`)
        .set('Authorization', `Bearer ${user2Token}`);

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('user');
      expect(res.body.adminCommunityIds).toEqual([]);

      const checkRes = await pool.query(
        `SELECT id FROM community_memberships WHERE user_id = $1 AND community_id = $2`,
        [user2Id, createdCommunityId]
      );
      expect(checkRes.rows.length).toBe(0);
    });

    it('returns 409 when the sole approved admin tries to leave', async () => {
      const res = await request(app)
        .delete(`/api/communities/${createdCommunityId}/membership`)
        .set('Authorization', `Bearer ${user1Token}`);

      expect(res.status).toBe(409);

      const checkRes = await pool.query(
        `SELECT id FROM community_memberships WHERE user_id = $1 AND community_id = $2`,
        [user1Id, createdCommunityId]
      );
      expect(checkRes.rows.length).toBe(1);
    });

    it('returns 200 when an admin leaves and another approved admin exists', async () => {
      await pool.query(
        `INSERT INTO community_memberships (user_id, community_id, role, status)
         VALUES ($1, $2, 'admin', 'approved')`,
        [user2Id, createdCommunityId]
      );

      const res = await request(app)
        .delete(`/api/communities/${createdCommunityId}/membership`)
        .set('Authorization', `Bearer ${user1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('user');
      expect(res.body.adminCommunityIds).not.toContain(createdCommunityId);

      const checkRes = await pool.query(
        `SELECT id FROM community_memberships WHERE user_id = $1 AND community_id = $2`,
        [user1Id, createdCommunityId]
      );
      expect(checkRes.rows.length).toBe(0);
    });
  });
});
