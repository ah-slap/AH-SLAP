import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db';
import {
  UserDto,
  AuthResponse,
  RegisterUserRequest,
  LoginUserRequest,
} from '../types/user';
import jwt from 'jsonwebtoken'; 


const router = Router();

// helper function to get JWT secret from environment variables
function getJwtSecret(): string {
  const secret =
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'test' ? 'test-secret' : '');
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }
  return secret;
}

// helper function to get user role and admin community IDs
async function getUserAccess(userId: number): Promise<{
  role: 'user' | 'admin';
  adminCommunityIds: number[];
}> {
  const result = await pool.query<{ community_id: number }>(
    `SELECT community_id
     FROM community_memberships
     WHERE user_id = $1 AND role = 'admin' AND status = 'approved'`,
    [userId]
  );

  const adminCommunityIds = result.rows.map((row) => row.community_id);
  return {
    role: adminCommunityIds.length > 0 ? 'admin' : 'user',
    adminCommunityIds,
  };
}


// Task C1: POST /api/users (Register a new user)
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { fullName, email, phone, password } = req.body as RegisterUserRequest;

    // 1. Input validation
    if (!fullName || !email || !password) {
      res.status(400).json({ error: 'fullName, email, and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      res.status(400).json({ error: 'Invalid email format.' });
      return;
    }

    // 2. Hash password before saving
    const passwordHash = await bcrypt.hash(password, 10);

    // 3. Insert into PostgreSQL & return camelCase UserDto
    const result = await pool.query<UserDto>(
      `INSERT INTO users (full_name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, full_name AS "fullName", email, phone, created_at AS "createdAt"`,
      [fullName.trim(), normalizedEmail, phone?.trim() || null, passwordHash]
    );
    
    // 4. Get user access info and generate JWT token - expires in 7 days
    const createdUser = result.rows[0];
    const access = await getUserAccess(createdUser.id);
    const token = jwt.sign({ userId: createdUser.id }, getJwtSecret(), {
      expiresIn: '7d',
    });

    const response: AuthResponse = {
      token,
      user: {
        ...createdUser,
        ...access,
      } as UserDto,
    };

    res.status(201).json(response);

  } catch (err: any) {
    // PostgreSQL unique_violation error code (duplicate email)
    if (err?.code === '23505') {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }
    next(err);
  }
});


// Task C2: POST /api/users/login (Authenticate existing user)
router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body as LoginUserRequest;

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    // 1. Fetch user + password_hash from DB
    const result = await pool.query(
      `SELECT id, full_name AS "fullName", email, phone, password_hash, created_at AS "createdAt"
       FROM users
       WHERE email = $1`,
      [normalizedEmail]
    );

    const userRow = result.rows[0];
    if (!userRow) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    // 2. Verify password against stored hash
    const isMatch = await bcrypt.compare(password, userRow.password_hash);
    if (!isMatch) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    // 3. Remove password_hash, compute role & adminCommunityIds from DB,
    // sign JWT with { userId } only, and return { token, user }

    const { password_hash, ...safeUser } = userRow;
    const access = await getUserAccess(safeUser.id);
    const token = jwt.sign({ userId: safeUser.id }, getJwtSecret(), {
      expiresIn: '7d',
    });

    const response: AuthResponse = {
      token,
      user: {
        ...safeUser,
        ...access,
      } as UserDto,
    };

    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

export default router;