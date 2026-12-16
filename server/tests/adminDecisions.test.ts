import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/db';
import { createNotification } from '../src/services/notificationService';

const mockClientQuery = jest.fn();
const mockClientRelease = jest.fn();
const mockClient = {
  query: mockClientQuery,
  release: mockClientRelease,
};

jest.mock('../src/db', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

jest.mock('../src/services/notificationService', () => ({
  createNotification: jest.fn(),
}));

const mockPoolQuery = pool.query as jest.Mock;
const mockPoolConnect = pool.connect as jest.Mock;
const mockCreateNotification = createNotification as jest.Mock;

const JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

function signToken(userId: number): string {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '1h' });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPoolConnect.mockResolvedValue(mockClient);
  mockCreateNotification.mockResolvedValue(undefined);
});

describe('PATCH /api/admin/join-requests/:id (SEC1)', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .send({ status: 'approved' });

    expect(res.status).toBe(401);
    expect(mockPoolQuery).not.toHaveBeenCalled();
    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it('returns 401 when JWT token is invalid', async () => {
    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .send({ status: 'approved' });

    expect(res.status).toBe(401);
    expect(mockPoolQuery).not.toHaveBeenCalled();
  });

  it('returns 403 when authenticated user is not an admin of any community', async () => {
    const token = signToken(1);
    mockPoolQuery.mockResolvedValueOnce({ rows: [] }); // requireCommunityAdmin check

    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(403);
    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it('returns 400 when join request :id is not a valid positive integer', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    const res = await request(app)
      .patch('/api/admin/join-requests/not-a-number')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(400);
    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it('returns 400 when status is invalid or missing', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'maybe' });

    expect(res.status).toBe(400);
    expect(mockPoolConnect).not.toHaveBeenCalled();
  });

  it('returns 404 and rolls back when join request does not exist', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    mockClientQuery
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // SELECT ... FOR UPDATE
      .mockResolvedValueOnce({}); // ROLLBACK

    const res = await request(app)
      .patch('/api/admin/join-requests/999')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(404);
    expect(mockClientQuery).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(mockClientQuery).toHaveBeenNthCalledWith(3, 'ROLLBACK');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);
  });

  it('returns 403 and rolls back when admin of com_a tries to decide a request for com_b', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] }); // Admin only of community 1

    mockClientQuery
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 7,
            user_id: 3,
            community_id: 2, // Request belongs to community 2 (com_b)
            status: 'pending',
            community_name: 'com_b',
          },
        ],
      })
      .mockResolvedValueOnce({}); // ROLLBACK

    const res = await request(app)
      .patch('/api/admin/join-requests/7')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(403);
    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);
  });

  it('returns 409 and rolls back when join request has already been decided', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    mockClientQuery
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 4,
            user_id: 1,
            community_id: 1,
            status: 'approved', // Already decided
            community_name: 'com_a',
          },
        ],
      })
      .mockResolvedValueOnce({}); // ROLLBACK

    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'declined' });

    expect(res.status).toBe(409);
    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);
  });

  it('returns 200, approves membership, clears admin notifications, notifies applicant, and commits', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    const updatedMembership = {
      id: 4,
      userId: 1,
      communityId: 1,
      role: 'member',
      status: 'approved',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    };

    mockClientQuery
      .mockResolvedValueOnce({}) // 1. BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 4,
            user_id: 1,
            community_id: 1,
            status: 'pending',
            community_name: 'com_a',
          },
        ],
      }) // 2. SELECT ... FOR UPDATE
      .mockResolvedValueOnce({ rows: [updatedMembership] }) // 3. UPDATE community_memberships
      .mockResolvedValueOnce({}) // 4. UPDATE notifications SET is_read = TRUE
      .mockResolvedValueOnce({}); // 5. COMMIT

    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updatedMembership);
    expect(mockClientQuery).toHaveBeenNthCalledWith(
      4,
      expect.stringMatching(
        /UPDATE notifications[\s\S]*SET is_read = TRUE[\s\S]*WHERE membership_id = \$1 AND type = 'join_request'/i
      ),
      [4]
    );
    expect(mockCreateNotification).toHaveBeenCalledWith(mockClient, {
      userId: 1,
      membershipId: 4,
      type: 'join_decision',
      message: expect.stringContaining('com_a'),
    });
    expect(mockClientQuery).toHaveBeenLastCalledWith('COMMIT');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);
  });

  it('returns 200 and declines a pending join request', async () => {
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    const declinedMembership = {
      id: 5,
      userId: 3,
      communityId: 1,
      role: 'member',
      status: 'declined',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-15T12:05:00.000Z',
    };

    mockClientQuery
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 5,
            user_id: 3,
            community_id: 1,
            status: 'pending',
            community_name: 'com_a',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [declinedMembership] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .patch('/api/admin/join-requests/5')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'declined' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('declined');
    expect(mockClientQuery).toHaveBeenLastCalledWith('COMMIT');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);
  });

  it('rolls back the transaction and releases client if createNotification fails', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const token = signToken(2);
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ community_id: 1 }] });

    mockClientQuery
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 4,
            user_id: 1,
            community_id: 1,
            status: 'pending',
            community_name: 'com_a',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ id: 4, status: 'approved' }] })
      .mockResolvedValueOnce({}) // UPDATE notifications
      .mockResolvedValueOnce({}); // ROLLBACK

    mockCreateNotification.mockRejectedValueOnce(new Error('DB notification error'));

    const res = await request(app)
      .patch('/api/admin/join-requests/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(res.status).toBe(500);
    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientQuery).not.toHaveBeenCalledWith('COMMIT');
    expect(mockClientRelease).toHaveBeenCalledTimes(1);

    consoleSpy.mockRestore();
  });
});