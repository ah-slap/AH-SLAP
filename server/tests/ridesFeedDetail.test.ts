process.env.JWT_SECRET = 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';

jest.mock('../src/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

import { pool } from '../src/db';
import app from '../src/app';
import { RidePostDto } from '../src/types/ride';

const mockQuery = pool.query as jest.Mock;

function makeAuthHeader(userId: number): string {
  const token = jwt.sign({ userId }, 'test-secret', { expiresIn: '1h' });
  return `Bearer ${token}`;
}

function mockApprovedMember(communityId = 1, membershipId = 42): void {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: communityId }] });
  mockQuery.mockResolvedValueOnce({ rows: [{ id: membershipId }] });
}

const authorRide: RidePostDto = {
  id: 10,
  communityId: 1,
  authorId: 5,
  authorName: 'Dana Cohen',
  postType: 'offer',
  origin: 'Technion Main Gate',
  destination: 'Haifa Hof HaCarmel',
  departureTime: '2026-06-01T09:00:00.000Z',
  seatsTotal: 3,
  seatsAvailable: 2,
  status: 'open',
  notes: 'Leaving near the library',
  createdAt: '2026-05-30T10:00:00.000Z',
  isAuthor: true,
  hasResponded: false,
};

beforeEach(() => {
  mockQuery.mockReset();
});

describe('GET /api/communities/:id/rides/:postId', () => {
  it('returns 401 when Authorization is missing or the JWT is invalid', async () => {
    const missing = await request(app).get('/api/communities/1/rides/10');
    expect(missing.status).toBe(401);

    const invalid = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', 'Bearer not-a-valid-token');
    expect(invalid.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 403 when the caller is pending, declined, or not a member', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: 'Access denied. You must be an approved member of this community.',
    });
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('returns 404 when the community does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/communities/99/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Community not found.' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns 400 when postId is abc, 0, or -3', async () => {
    for (const postId of ['abc', '0', '-3']) {
      mockQuery.mockReset();
      mockApprovedMember(1);

      const res = await request(app)
        .get(`/api/communities/1/rides/${postId}`)
        .set('Authorization', makeAuthHeader(5));

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Invalid ride post ID.' });
      expect(mockQuery).toHaveBeenCalledTimes(2);
    }
  });

  it('returns 404 when the ride post does not exist', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/communities/1/rides/999')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Ride post not found.' });
  });

  it('isolates ride posts across communities and returns 404', async () => {
    mockApprovedMember(2);
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/communities/2/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(404);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('WHERE rp.id = $2 AND rp.community_id = $3');
    expect(params).toEqual([5, 10, 2]);
  });

  it('returns 200 with isAuthor true for the post author', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [authorRide] });

    const res = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(authorRide);
    expect(res.body).toMatchObject({ isAuthor: true, hasResponded: false });
  });

  it('returns 200 with hasResponded true for an accepted responder', async () => {
    const responderRide: RidePostDto = {
      ...authorRide,
      authorId: 8,
      authorName: 'Noam Levi',
      isAuthor: false,
      hasResponded: true,
    };
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [responderRide] });

    const res = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ isAuthor: false, hasResponded: true });
  });

  it('returns 200 with isAuthor false and hasResponded false for a bystander', async () => {
    const bystanderRide: RidePostDto = {
      ...authorRide,
      authorId: 8,
      authorName: 'Noam Levi',
      isAuthor: false,
      hasResponded: false,
    };
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [bystanderRide] });

    const res = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ isAuthor: false, hasResponded: false });
  });

  it('does not expose private fields in SQL or JSON', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [authorRide] });

    const res = await request(app)
      .get('/api/communities/1/rides/10')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql] = mockQuery.mock.calls[2];
    const lowerSql = String(sql).toLowerCase();
    const lowerJson = JSON.stringify(res.body).toLowerCase();
    for (const forbidden of ['phone', 'email', 'password_hash']) {
      expect(lowerSql).not.toContain(forbidden);
      expect(lowerJson).not.toContain(forbidden);
    }
  });
});
