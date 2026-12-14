//Set JWT_SECRET before importing app/middleware so local .env and CI always match
process.env.JWT_SECRET = 'test-secret';

import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

//Replace ../src/db with a fake pool so tests run in CI without PostgreSQL
jest.mock('../src/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

import {pool} from '../src/db';
import app from '../src/app';
import { requireAuth } from '../src/middleware/auth';
import {requireApprovedMember} from '../src/middleware/membership';

//Cast pool.query to jest.Mock so TypeScript gives us mockResolvedValueOnce & mockReset
const mockQuery = pool.query as jest.Mock;

// Helper that generates a valid "Bearer <token>" header for any fake userId
function makeAuthHeader(userId: number):string {
    //generates a signed JWT token signed with 'test-secret', valid for 1 hour
    const token = jwt.sign({userId}, 'test-secret', { expiresIn:'1h'});
    return `Bearer ${token}`;
}

//isolated express app to test requireApprovedMember 
const membershipTestApp = express();
//creates a temporary test route with a dynamic :id parameter 
membershipTestApp.get('/test-communities/:id', requireAuth, requireApprovedMember,
                    //this handler only runs if both requireAuth and requireApprovedMember call next()
                    //reaching this handler proves both middlewares called next() and allowed the request through
                     (_req, res) => {res.status(200).json({ok: true});});

//runs automatically before every it(...) test - mockReset wipes the call log and any
//leftover queued fake DB responses so tests don't interfere with each other 
beforeEach(() => {mockQuery.mockReset();});

//groups related tests under one heading in the terminal output
describe('requireApprovedMember middleware', () => {
    it('returns 400 for an invalid community ID', async () => {
        const res = await request(membershipTestApp)
            .get('/test-communities/abc')
            //attaches the HTTP Authorization header to the simulated request as if user 5 is logged in
            .set('Authorization', makeAuthHeader(5));
        expect(res.status).toBe(400);
        expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns 404 when the community does not exist', async () => {
        //simulates no community with ID 99 exists in the communities table
        //{rows: []} is what's returned to communityRes in requireApprovedMember
        mockQuery.mockResolvedValueOnce({ rows: [] });
        const res = await request(membershipTestApp)
            .get('/test-communities/99')
            .set('Authorization', makeAuthHeader(5));
        //the three expect lines verify the result
        expect(res.status).toBe(404);
        expect(res.body).toEqual({error: 'Community not found.'});
        expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('returns 403 when the user is pending, declined, or not a member', async () => {
        //Query 1 (community exists) -> found (simulates community with ID 1 existing in the communities table)
        mockQuery.mockResolvedValueOnce({rows: [{id: 1}]});
        //Query 2 (approved membership check) -> 0 rows (simulates 'no approved row was found in community_memberships for this user and community')
        mockQuery.mockResolvedValueOnce({rows: []});
        const res = await request(membershipTestApp)
            .get('/test-communities/1')
            .set('Authorization', makeAuthHeader(5));
        expect(res.status).toBe(403);
        expect(mockQuery).toHaveBeenCalledTimes(2);
        expect(mockQuery.mock.calls[1][1]).toEqual([5, 1]);
    });

    it('calls next() and returns 200 when the user is an approved member', async () => {
        //Query 1 (community exists) -> found
        mockQuery.mockResolvedValueOnce({rows: [{id: 1}]});
        //Query 2 (approved membership check) -> found
        mockQuery.mockResolvedValueOnce({rows: [{id: 42}]});
        const res = await request(membershipTestApp) 
            .get('/test-communities/1')
            .set('Authorization', makeAuthHeader(5));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ok: true});
        expect(mockQuery).toHaveBeenCalledTimes(2);
        expect(mockQuery.mock.calls[1][1]).toEqual([5, 1]);
    });
});


describe('GET /api/admin/join-requests', () => {
    const sampleRequest = {
        id: 12, userId: 5,
        fullName: 'Dana Cohen',
        email: 'dana@campus.technion.ac.il',
        communityId: 1, communityName: 'com_a',
        status: 'pending', createdAt: '2026-01-01T10:00:00.000Z',
    };

    it('returns pending requests scoped to the admin communities', async () => {
        //Query 1: requireCommunityAdmin loads the community IDs user 5 administers
        mockQuery.mockResolvedValueOnce({rows: [{community_id: 1}]});
        //Query 2: getPendingJoinRequests fetches matching pending rows
        mockQuery.mockResolvedValueOnce({rows: [sampleRequest]});
        const res = await request(app)
            .get('/api/admin/join-requests')
            .set('Authorization', makeAuthHeader(5));
        expect(res.status).toBe(200);
        expect(res.body).toEqual([sampleRequest]);
        expect(mockQuery).toHaveBeenCalledTimes(2);
        expect(mockQuery.mock.calls[1][1]).toEqual([[1]]);
    });

    it('applies parameterized case-insensitive ?search= filter across name, email and community', async () => {
        mockQuery.mockResolvedValueOnce({rows: [{community_id: 1}]});
        mockQuery.mockResolvedValueOnce({rows: [sampleRequest]});
        const res = await request(app)
            .get('/api/admin/join-requests?search=dana')
            .set('Authorization', makeAuthHeader(2));
        expect(res.status).toBe(200);
        expect(res.body).toEqual([sampleRequest]);

        const [sql, params] = mockQuery.mock.calls[1];
        //checks that the SQL string in the controller contains the following
        expect(sql).toContain('u.full_name ILIKE $2');
        expect(sql).toContain('u.email ILIKE $2');
        expect(sql).toContain('c.name ILIKE $2');
        expect(params).toEqual([[1], '%dana%']);
    });

    it('ignores empty or whitespace-only ?search= query strings', async () => {
        mockQuery.mockResolvedValueOnce({rows: [{community_id: 1}]});
        mockQuery.mockResolvedValueOnce({rows: [sampleRequest]});
        const res = await request(app)
            .get('/api/admin/join-requests?search=%20%20%20')
            .set('Authorization', makeAuthHeader(2));
        expect(res.status).toBe(200);
        const [sql, params] = mockQuery.mock.calls[1];
        //checks no useless search clause was added
        expect(sql).not.toContain('ILIKE');
        expect(params).toEqual([[1]]);
    });

    it('narrows results when ?communityId= is one of the admin communities', async() => {
        //user 2 is both an admin of community 1 and of community 2
        mockQuery.mockResolvedValueOnce({rows: [{community_id: 1}, {community_id: 2}],});
        mockQuery.mockResolvedValueOnce({rows: [sampleRequest]});
        //controller sees communityId=2 so it narrows it down to [2]
        const res = await request(app)
            .get('/api/admin/join-requests?communityId=2')
            .set('Authorization', makeAuthHeader(2));
        expect(res.status).toBe(200);
        //checks that our SQL only queried community 2 and not both
        expect(mockQuery.mock.calls[1][1]).toEqual([[2]]);
    });

    it('returns 403 when ?communityId= is not managed by this admin', async () => {
        //admin only manages community 1
        mockQuery.mockResolvedValueOnce({rows: [{community_id: 1}]});
        //requests community 2
        const res = await request(app)
            .get('/api/admin/join-requests?communityId=2')
            .set('Authorization', makeAuthHeader(2));
        expect(res.status).toBe(403);
        expect(mockQuery).toHaveBeenCalledTimes(1);
    });
});


describe('GET /api/notifications', () => { 
    it('returns 401 when no Authorization token is provided', async() => {
        //.set('Authorization', ...) intentionally omitted
        const res = await request(app).get('/api/notifications');
        //requireAuth catches the missing header and sends 401
        expect(res.status).toBe(401);
        //proves the route handler never ran a DB query
        expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns the logged-in user notifications ordered newest first', async()=> {
        const fakeNotifications = [{
        id: 11,
        userId: 5,
        membershipId: 12,
        type: 'join_decision',
        message: 'Your request to join com_a was approved.',
        isRead: false,
        createdAt: '2026-01-02T12:00:00.000Z',
      },
      {
        id: 10,
        userId: 5,
        membershipId: 9,
        type: 'general',
        message: 'Welcome to Ah-Slap!',
        isRead: true,
        createdAt: '2026-01-01T08:00:00.000Z',
      },];
    
    mockQuery.mockResolvedValueOnce({rows: fakeNotifications});
    const res = await request(app)
    .get('/api/notifications')
    .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    //proves the whole array was returned
    expect(res.body).toEqual(fakeNotifications);
    
    const [sql, params] = mockQuery.mock.calls[0];
    //filtered strictly by the logged in user
    expect(sql).toContain('WHERE user_id = $1');
    //sorted newest first
    expect(sql).toContain('ORDER BY created_at DESC');
    expect(params).toEqual([5]);
    });
});


describe('PATCH /api/notifications/:id/read', () => {
  it('returns 400 when notification ID is not a positive integer', async() => {
    const res = await request(app)
      .patch('/api/notifications/abc/read')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid notification ID.' });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 200 and updated notification when marking own notification read', async()=> {
    const updatedNotification = {
      id: 11,
      userId: 5,
      membershipId: 12,
      type: 'join_decision',
      message: 'Your request to join com_a was approved.',
      isRead: true,
      createdAt: '2026-01-02T12:00:00.000Z',
    };

    mockQuery.mockResolvedValueOnce({ rows: [updatedNotification] });

    const res = await request(app)
      .patch('/api/notifications/11/read')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updatedNotification);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('WHERE id = $1 AND user_id = $2');
    expect(params).toEqual([11, 5]);
  });

  it('returns 404 when trying to mark another user notification as read', async () => {
    //WHERE id = $1 AND user_id = $2 matches 0 rows for another user's alert
    mockQuery.mockResolvedValueOnce({ rows: [] });
    //user 5 tries to mark notification 99 (which belongs to another user) as read
    const res = await request(app)
      .patch('/api/notifications/99/read')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Notification not found.' });
    expect(mockQuery.mock.calls[0][1]).toEqual([99, 5]);
  });
});