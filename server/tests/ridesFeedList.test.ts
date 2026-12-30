// Set JWT_SECRET before importing app/middleware so local .env and CI always match
process.env.JWT_SECRET = 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';

// Replace ../src/db with a fake pool so tests run in CI without PostgreSQL
jest.mock('../src/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

import { pool } from '../src/db';
import app from '../src/app';
import { RidePostDto } from '../src/types/ride';

// Cast pool.query to jest.Mock for mockResolvedValueOnce & mockReset helpers
const mockQuery = pool.query as jest.Mock;

// Generates a valid "Bearer <token>" Authorization header for a fake userId
function makeAuthHeader(userId: number): string {
  const token = jwt.sign({ userId }, 'test-secret', { expiresIn: '1h' });
  return `Bearer ${token}`;
}

// requireApprovedMember runs 2 DB queries before the controller is reached:
//   Call 0: checks that the community exists
//   Call 1: checks that the caller is an approved member of that community
// After this helper, the controller's feed query will be mockQuery.mock.calls[2].
function mockApprovedMember(communityId = 1, membershipId = 42): void {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: communityId }] });
  mockQuery.mockResolvedValueOnce({ rows: [{ id: membershipId }] });
}

// Reusable fake ride rows matching the RidePostDto contract
const sampleRides: RidePostDto[] = [
  {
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
  },
  {
    id: 11,
    communityId: 1,
    authorId: 8,
    authorName: 'Noam Levi',
    postType: 'request',
    origin: 'Haifa Merkaz',
    destination: 'Technion CS Faculty',
    departureTime: '2026-06-01T11:30:00.000Z',
    seatsTotal: 1,
    seatsAvailable: 0,
    status: 'matched',
    notes: '',
    createdAt: '2026-05-30T12:00:00.000Z',
    isAuthor: false,
    hasResponded: true,
  },
];

// Wipe call history and queued fake DB responses before every test
beforeEach(() => {
  mockQuery.mockReset();
});

describe('GET /api/communities/:id/rides', () => {
  // Test 1: Default unfiltered feed returns full RidePostDto fields
  it('returns 200 with unfiltered rides including authorName, seatsAvailable, isAuthor, and hasResponded', async () => {
    mockApprovedMember(1);
    // Call 2: controller fetches ride posts
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const res = await request(app)
      .get('/api/communities/1/rides')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sampleRides);
    expect(res.body[0]).toMatchObject({
      authorName: 'Dana Cohen',
      seatsAvailable: 2,
      isAuthor: true,
      hasResponded: false,
    });
    expect(res.body[1]).toMatchObject({
      authorName: 'Noam Levi',
      seatsAvailable: 0,
      isAuthor: false,
      hasResponded: true,
    });
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  // Test 2: Empty community or no matching rides returns 200 []
  it('returns 200 with an empty array when no rides match', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/communities/1/rides')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  // Test 3: Verify visibility rule (exclude cancelled) and feed sort order
  it('excludes cancelled rides and orders by departure_time ASC, created_at DESC', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const res = await request(app)
      .get('/api/communities/1/rides')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain("rp.status <> 'cancelled'");
    expect(sql).toContain('ORDER BY rp.departure_time ASC, rp.created_at DESC');
    // $1 = userId (5), $2 = communityId (1)
    expect(params).toEqual([5, 1]);
  });

  // Test 4: Valid ?type=offer and ?type=request append parameterized post_type filter
  it('applies parameterized rp.post_type = $3 for ?type=offer and ?type=request', async () => {
    for (const postType of ['offer', 'request'] as const) {
      mockQuery.mockReset();
      mockApprovedMember(1);
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .get(`/api/communities/1/rides?type=${postType}`)
        .set('Authorization', makeAuthHeader(5));

      expect(res.status).toBe(200);
      const [sql, params] = mockQuery.mock.calls[2];
      expect(sql).toContain('rp.post_type = $3');
      expect(params).toEqual([5, 1, postType]);
    }
  });

  // Test 5: Invalid ?type value fails fast with 400 before querying ride_posts (bus is an example for in invalid value, can only be offer and request)
  it('returns 400 for an invalid ?type=bus without executing the feed query', async () => {
    mockApprovedMember(1);

    const res = await request(app)
      .get('/api/communities/1/rides?type=bus')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
    // Only the 2 requireApprovedMember queries ran; the 3rd (feed) query was skipped
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  // Test 6: ?search= adds case-insensitive ILIKE across origin and destination
  it('applies parameterized ILIKE on both origin and destination for ?search=haifa', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const res = await request(app)
      .get('/api/communities/1/rides?search=haifa')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('(rp.origin ILIKE $3 OR rp.destination ILIKE $3)');
    expect(params).toEqual([5, 1, '%haifa%']);
  });

  // Test 7: Whitespace-only ?search=%20%20 is ignored cleanly
  it('ignores whitespace-only ?search= query strings', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const res = await request(app)
      .get('/api/communities/1/rides?search=%20%20')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).not.toContain('ILIKE');
    expect(params).toEqual([5, 1]);
  });

  // Test 8: Valid ?from and ?to timestamps append parameterized departure_time bounds
  it('applies parameterized departure_time bounds for valid ?from and ?to', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const from = '2026-06-01T08:00:00.000Z';
    const to = '2026-06-01T18:00:00.000Z';

    const res = await request(app)
      .get(`/api/communities/1/rides?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('rp.departure_time >= $3');
    expect(sql).toContain('rp.departure_time <= $4');
    expect(params).toEqual([5, 1, from, to]);
  });

  // Test 9: Invalid date strings or inverted windows (from > to) return 400
  it('returns 400 for malformed ?from=not-a-date or inverted window (from > to)', async () => {
    // Case A: Malformed timestamp
    mockApprovedMember(1);
    const badDateRes = await request(app)
      .get('/api/communities/1/rides?from=not-a-date')
      .set('Authorization', makeAuthHeader(5));

    expect(badDateRes.status).toBe(400);
    expect(badDateRes.body).toHaveProperty('error');
    expect(mockQuery).toHaveBeenCalledTimes(2);

    // Case B: Valid dates, but "from" is later than "to"
    mockQuery.mockReset();
    mockApprovedMember(1);
    const invertedRes = await request(app)
      .get(
        '/api/communities/1/rides?from=2026-06-02T10:00:00.000Z&to=2026-06-01T10:00:00.000Z'
      )
      .set('Authorization', makeAuthHeader(5));

    expect(invertedRes.status).toBe(400);
    expect(invertedRes.body).toHaveProperty('error');
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  // Test 10: All filters combined use sequential $3-$6 placeholders + strict privacy check
  it('combines all filters with sequential $3-$6 params and exposes no private user fields', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [sampleRides[0]] });

    const from = '2026-06-01T08:00:00.000Z';
    const to = '2026-06-01T18:00:00.000Z';

    const res = await request(app)
      .get(
        `/api/communities/1/rides?type=offer&search=technion&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      )
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];

    // Verify dynamic parameter indexing ($3, $4, $5, $6) lines up with params array
    expect(sql).toContain('rp.post_type = $3');
    expect(sql).toContain('(rp.origin ILIKE $4 OR rp.destination ILIKE $4)');
    expect(sql).toContain('rp.departure_time >= $5');
    expect(sql).toContain('rp.departure_time <= $6');
    expect(params).toEqual([5, 1, 'offer', '%technion%', from, to]);

    // Strict privacy check: neither the SQL query nor JSON payload may leak private fields
    const lowerSql = String(sql).toLowerCase();
    const lowerJson = JSON.stringify(res.body).toLowerCase();
    for (const forbidden of ['phone', 'email', 'password_hash']) {
      expect(lowerSql).not.toContain(forbidden);
      expect(lowerJson).not.toContain(forbidden);
    }
  });

  // Test 11: Moovit-style origin & destination search matches origin OR destination and ranks exact matches first
  it('matches origin OR destination when both ?origin and ?destination are provided', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: sampleRides });

    const res = await request(app)
      .get('/api/communities/1/rides?origin=Technion&destination=Tel%20Aviv')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('(rp.origin ILIKE $3 OR rp.destination ILIKE $4)');
    expect(sql).toContain('CASE WHEN rp.origin ILIKE $3 AND rp.destination ILIKE $4 THEN 0 ELSE 1 END ASC');
    expect(params).toEqual([5, 1, '%Technion%', '%Tel Aviv%']);
  });

  // Test 12: Individual ?origin or ?destination filters match their respective column
  it('filters by origin alone or destination alone when only one is supplied', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [sampleRides[0]] });

    const originRes = await request(app)
      .get('/api/communities/1/rides?origin=Haifa')
      .set('Authorization', makeAuthHeader(5));
    expect(originRes.status).toBe(200);
    const [originSql, originParams] = mockQuery.mock.calls[2];
    expect(originSql).toContain('rp.origin ILIKE $3');
    expect(originSql).not.toContain('rp.destination ILIKE');
    expect(originParams).toEqual([5, 1, '%Haifa%']);

    mockQuery.mockReset();
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [sampleRides[1]] });

    const destRes = await request(app)
      .get('/api/communities/1/rides?destination=Technion')
      .set('Authorization', makeAuthHeader(5));
    expect(destRes.status).toBe(200);
    const [destSql, destParams] = mockQuery.mock.calls[2];
    expect(destSql).toContain('rp.destination ILIKE $3');
    expect(destSql).not.toContain('rp.origin ILIKE');
    expect(destParams).toEqual([5, 1, '%Technion%']);
  });

  // Test 13: ?username= filters by poster display name without touching private columns
  it('filters by ?username= using u.full_name ILIKE without exposing private columns', async () => {
    mockApprovedMember(1);
    mockQuery.mockResolvedValueOnce({ rows: [sampleRides[0]] });

    const res = await request(app)
      .get('/api/communities/1/rides?origin=Technion&destination=Haifa&username=Dana')
      .set('Authorization', makeAuthHeader(5));

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('(rp.origin ILIKE $3 OR rp.destination ILIKE $4)');
    expect(sql).toContain('u.full_name ILIKE $5');
    expect(params).toEqual([5, 1, '%Technion%', '%Haifa%', '%Dana%']);

    const lowerSql = String(sql).toLowerCase();
    for (const forbidden of ['phone', 'email', 'password_hash']) {
      expect(lowerSql).not.toContain(forbidden);
    }
  });
});