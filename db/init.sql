-- Ah-Slap! MVP Starter Schema (PostgreSQL)
-- Run via: npm run db:init (inside server/)
-- Or via psql: PGPASSWORD='...' psql -h 127.0.0.1 -U ahslap_user -d ahslap_db -f db/init.sql

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20),
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS communities (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    code VARCHAR(100) UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS community_memberships (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, community_id)
);

CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    membership_id INTEGER REFERENCES community_memberships(id) ON DELETE CASCADE,
    type VARCHAR(30) NOT NULL DEFAULT 'general' CHECK (type IN ('join_request', 'join_decision', 'general')),
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Pre-seeded test user (password: 'test') so Task C2 (Login) can be tested immediately
INSERT INTO users (full_name, email, phone, password_hash)
VALUES (
    'Test Student',
    'test@campus.technion.ac.il',
    '050-0000000',
    '$2a$10$wufkcKQ0DuN9cyMazVnXyOjqsWova07wpeKOW97g1tcE.iqyJESMm'
)
ON CONFLICT (email) DO NOTHING;

-- Pre-seeded test admin (password: 'admin123')
INSERT INTO users (full_name, email, phone, password_hash)
VALUES (
    'Test Admin',
    'testa@campus.technion.ac.il',
    '052-0000000',
    '$2a$10$Y8BH21jfeOPpmfADqZVQrOIHulUCiFD/h6H3Bqx3IelQnI8.SnGJW'
)
ON CONFLICT (email) DO NOTHING;

-- Pre-seeded communities
INSERT INTO communities (name, description, code)
VALUES (
    'com_a',
    'General community (a) for all users',
    'code_a'
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO communities (name, description, code)
VALUES (
    'com_b',
    'General community (b) for all users',
    'code_b'
)
ON CONFLICT (name) DO NOTHING;

-- Assign Test Admin as approved admin of com_a (looked up dynamically by email & name)
INSERT INTO community_memberships (user_id, community_id, role, status)
SELECT u.id, c.id, 'admin', 'approved'
FROM users u, communities c
WHERE u.email = 'testa@campus.technion.ac.il' AND c.name = 'com_a'
ON CONFLICT (user_id, community_id) DO NOTHING;
