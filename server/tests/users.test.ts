import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app'; // אם ב-health.test.ts זה '../src/index', לעדכן בהתאם
import { pool } from '../src/db';

jest.mock('../src/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock('bcryptjs', () => ({
  hash: jest.fn().mockResolvedValue('hashed_password_123'),
  compare: jest.fn(),
}));

const mockQuery = pool.query as jest.Mock;
const mockCompare = bcrypt.compare as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('POST /api/users (Task C1)', () => {
  it('returns 201 and created UserDto on valid input', async () => {
    const fakeUser = {
      id: 1,
      fullName: 'Itay Test',
      email: 'itay@campus.technion.ac.il',
      phone: '050-1234567',
      createdAt: '2026-12-01T12:00:00.000Z',
    };
    mockQuery
    .mockResolvedValueOnce({ rows: [fakeUser] }) // 1. INSERT INTO users
    .mockResolvedValueOnce({ rows: [] });        // 2. SELECT community_id (getUserAccess)

    const res = await request(app)
      .post('/api/users')
      .send({
        fullName: 'Itay Test',
        email: 'Itay@campus.technion.ac.il',
        phone: '050-1234567',
        password: 'secret123',
      });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token.length).toBeGreaterThan(0);
    expect(res.body.user).toEqual({
      ...fakeUser,
      role: 'user',
      adminCommunityIds: [],
    });
  });

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app)
      .post('/api/users')
      .send({ fullName: 'Itay Test', email: 'itay@campus.technion.ac.il' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when email format is invalid', async () => {
    const res = await request(app)
      .post('/api/users')
      .send({
        fullName: 'Itay Test',
        email: 'not-an-email',
        phone: '050-1234567',
        password: 'secret123',
      });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 409 when email already exists (Postgres 23505)', async () => {
    mockQuery.mockRejectedValueOnce({ code: '23505' });

    const res = await request(app)
      .post('/api/users')
      .send({
        fullName: 'Itay Test',
        email: 'dup@campus.technion.ac.il',
        phone: '050-1234567',
        password: 'secret123',
      });

    expect(res.status).toBe(409);
  });
});

describe('POST /api/users/login (Task C2)', () => {
  it('returns 200 and UserDto (without password_hash) on valid credentials', async () => {
    const dbRow = {
      id: 1,
      fullName: 'Itay Test',
      email: 'itay@campus.technion.ac.il',
      phone: '050-1234567',
      password_hash: 'hashed_password_123',
      createdAt: '2026-12-01T12:00:00.000Z',
    };
    mockQuery.mockResolvedValueOnce({ rows: [dbRow] })
    .mockResolvedValueOnce({ rows: [] });
    mockCompare.mockResolvedValueOnce(true);

    const res = await request(app)
      .post('/api/users/login')
      .send({ email: 'itay@campus.technion.ac.il', password: 'secret123' });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token.length).toBeGreaterThan(0);
    expect(res.body.user).toEqual({
      id: 1,
      fullName: 'Itay Test',
      email: 'itay@campus.technion.ac.il',
      phone: '050-1234567',
      createdAt: '2026-12-01T12:00:00.000Z',
      role: 'user',
      adminCommunityIds: [],
    });
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('returns 400 when email or password is missing', async () => {
    const res = await request(app)
      .post('/api/users/login')
      .send({ email: 'itay@campus.technion.ac.il' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 401 when user is not found', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/users/login')
      .send({ email: 'nobody@campus.technion.ac.il', password: 'secret123' });

    expect(res.status).toBe(401);
  });

  it('returns 401 when password does not match', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 1, email: 'itay@campus.technion.ac.il', password_hash: 'hashed_password_123' }],
    });
    mockCompare.mockResolvedValueOnce(false);

    const res = await request(app)
      .post('/api/users/login')
      .send({ email: 'itay@campus.technion.ac.il', password: 'wrongpassword' });

    expect(res.status).toBe(401);
  });
});