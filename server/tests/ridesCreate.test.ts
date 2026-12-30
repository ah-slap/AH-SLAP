import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/db';

describe('Community Rides Create & Cancel (US 7 & US 8)', () => {
  let comAId: number;
  let authorToken: string;
  let authorId: number;
  let otherMemberToken: string;
  let otherMemberId: number;
  let unapprovedToken: string;
  let unapprovedId: number;
  let createdOfferId: number;

  const createdUserIds: number[] = [];

  const futureDepartureIso = () =>
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const pastDepartureIso = () =>
    new Date(Date.now() - 60 * 60 * 1000).toISOString();

  async function registerUser(
    label: string,
    fullName: string
  ): Promise<{ id: number; token: string }> {
    const uniqueEmail = `rides.${label}.${Date.now()}.${Math.floor(Math.random() * 10000)}@campus.technion.ac.il`;
    const res = await request(app).post('/api/users').send({
      fullName,
      email: uniqueEmail,
      phone: '050-2223344',
      password: 'password123',
    });

    expect(res.status).toBe(201);
    createdUserIds.push(res.body.user.id);
    return { id: res.body.user.id, token: res.body.token };
  }

  beforeAll(async () => {
    const comRes = await pool.query<{ id: number }>(
      `SELECT id FROM communities WHERE name = 'com_a' OR code = 'com_a' LIMIT 1`
    );
    expect(comRes.rows.length).toBe(1);
    comAId = comRes.rows[0].id;

    const author = await registerUser('author', 'Ride Author');
    authorId = author.id;
    authorToken = author.token;

    const otherMember = await registerUser('other', 'Other Approved Member');
    otherMemberId = otherMember.id;
    otherMemberToken = otherMember.token;

    const unapproved = await registerUser('unapproved', 'Unapproved User');
    unapprovedId = unapproved.id;
    unapprovedToken = unapproved.token;

    // Approve author and otherMember in com_a; leave unapproved without approved membership
    await pool.query(
      `INSERT INTO community_memberships (user_id, community_id, role, status)
       VALUES ($1, $3, 'member', 'approved'), ($2, $3, 'member', 'approved')
       ON CONFLICT (user_id, community_id) DO UPDATE SET status = 'approved'`,
      [authorId, otherMemberId, comAId]
    );
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await pool.query('DELETE FROM ride_posts WHERE author_id = ANY($1::int[])', [
        createdUserIds,
      ]);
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

  describe('POST /api/communities/:id/rides', () => {
    it('returns 401 when called without authentication', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .send({
          postType: 'offer',
          origin: 'Technion',
          destination: 'Tel Aviv',
          departureTime: futureDepartureIso(),
          seatsTotal: 3,
        });

      expect(res.status).toBe(401);
    });

    it('returns 403 when called by a user who is not an approved member', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${unapprovedToken}`)
        .send({
          postType: 'request',
          origin: 'Haifa',
          destination: 'Technion',
          departureTime: futureDepartureIso(),
        });

      expect(res.status).toBe(403);
      expect(unapprovedId).toBeGreaterThan(0);
    });

    it('creates a ride offer (201) with full RidePostDto and no phone/email leak', async () => {
      const departureTime = futureDepartureIso();
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'offer',
          origin: '  Technion Main Gate  ',
          destination: '  Tel Aviv Center  ',
          departureTime,
          seatsTotal: 3,
          notes: '  Trunk space available  ',
        });

      expect(res.status).toBe(201);
      expect(typeof res.body.id).toBe('number');
      expect(res.body.communityId).toBe(comAId);
      expect(res.body.authorId).toBe(authorId);
      expect(res.body.authorName).toBe('Ride Author');
      expect(res.body.postType).toBe('offer');
      expect(res.body.origin).toBe('Technion Main Gate');
      expect(res.body.destination).toBe('Tel Aviv Center');
      expect(res.body.seatsTotal).toBe(3);
      expect(res.body.seatsAvailable).toBe(3);
      expect(res.body.status).toBe('open');
      expect(res.body.notes).toBe('Trunk space available');
      expect(res.body.isAuthor).toBe(true);
      expect(res.body.hasResponded).toBe(false);
      // Privacy check: public DTO must never expose contact details
      expect(res.body.email).toBeUndefined();
      expect(res.body.phone).toBeUndefined();

      createdOfferId = res.body.id;
    });

    it('creates a ride request (201) defaulting seatsTotal to 1 and notes to empty string', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'request',
          origin: 'Hof HaCarmel',
          destination: 'Technion Taub',
          departureTime: futureDepartureIso(),
        });

      expect(res.status).toBe(201);
      expect(res.body.postType).toBe('request');
      expect(res.body.seatsTotal).toBe(1);
      expect(res.body.seatsAvailable).toBe(1);
      expect(res.body.notes).toBe('');
      expect(res.body.status).toBe('open');
    });

    it('returns 400 for an invalid postType', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'carpool',
          origin: 'Technion',
          destination: 'Haifa',
          departureTime: futureDepartureIso(),
          seatsTotal: 2,
        });

      expect(res.status).toBe(400);
    });

    it('returns 400 when origin or destination is missing/blank', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'request',
          origin: '   ',
          destination: 'Technion',
          departureTime: futureDepartureIso(),
        });

      expect(res.status).toBe(400);
    });

    it('returns 400 when departureTime is in the past', async () => {
      const res = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'offer',
          origin: 'Technion',
          destination: 'Tel Aviv',
          departureTime: pastDepartureIso(),
          seatsTotal: 2,
        });

      expect(res.status).toBe(400);
    });

    it('returns 400 when seatsTotal is invalid or missing for an offer', async () => {
      const zeroSeatsRes = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'offer',
          origin: 'Technion',
          destination: 'Tel Aviv',
          departureTime: futureDepartureIso(),
          seatsTotal: 0,
        });
      expect(zeroSeatsRes.status).toBe(400);

      const missingSeatsRes = await request(app)
        .post(`/api/communities/${comAId}/rides`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          postType: 'offer',
          origin: 'Technion',
          destination: 'Tel Aviv',
          departureTime: futureDepartureIso(),
        });
      expect(missingSeatsRes.status).toBe(400);
    });
  });

  describe('PATCH /api/communities/:id/rides/:postId/cancel', () => {
    it('returns 401 when called without authentication', async () => {
      const res = await request(app).patch(
        `/api/communities/${comAId}/rides/${createdOfferId}/cancel`
      );
      expect(res.status).toBe(401);
    });

    it('returns 403 when called by an unapproved user', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/${createdOfferId}/cancel`)
        .set('Authorization', `Bearer ${unapprovedToken}`);
      expect(res.status).toBe(403);
    });

    it('returns 403 when a different approved member tries to cancel someone else’s post', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/${createdOfferId}/cancel`)
        .set('Authorization', `Bearer ${otherMemberToken}`);

      expect(res.status).toBe(403);
    });

    it('returns 400 for a non-integer postId', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/abc/cancel`)
        .set('Authorization', `Bearer ${authorToken}`);

      expect(res.status).toBe(400);
    });

    it('returns 404 for a non-existent postId', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/999999/cancel`)
        .set('Authorization', `Bearer ${authorToken}`);

      expect(res.status).toBe(404);
    });

    it('returns 200 when the author cancels their own ride post and persists cancelled status', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/${createdOfferId}/cancel`)
        .set('Authorization', `Bearer ${authorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdOfferId);
      expect(res.body.status).toBe('cancelled');
      expect(res.body.isAuthor).toBe(true);

      const dbRes = await pool.query<{ status: string }>(
        'SELECT status FROM ride_posts WHERE id = $1',
        [createdOfferId]
      );
      expect(dbRes.rows[0]?.status).toBe('cancelled');
    });

    it('returns 409 when trying to cancel an already cancelled ride post', async () => {
      const res = await request(app)
        .patch(`/api/communities/${comAId}/rides/${createdOfferId}/cancel`)
        .set('Authorization', `Bearer ${authorToken}`);

      expect(res.status).toBe(409);
    });
  });
});