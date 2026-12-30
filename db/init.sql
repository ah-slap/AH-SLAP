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


CREATE TABLE IF NOT EXISTS ride_posts (
    id SERIAL PRIMARY KEY,
    community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_type VARCHAR(20) NOT NULL CHECK (post_type IN ('request', 'offer')),
    origin VARCHAR(255) NOT NULL,
    destination VARCHAR(255) NOT NULL,
    departure_time TIMESTAMPTZ NOT NULL,
    seats_total INTEGER NOT NULL DEFAULT 1 CHECK (seats_total >= 1),
    seats_available INTEGER NOT NULL DEFAULT 1 CHECK (seats_available >= 0 AND seats_available <= seats_total),
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ride_responses (
    id SERIAL PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES ride_posts(id) ON DELETE CASCADE,
    responder_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'removed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (post_id, responder_id)
);

DO $$
BEGIN
    ALTER TABLE ride_responses DROP CONSTRAINT IF EXISTS ride_responses_status_check;
    ALTER TABLE ride_responses
        ADD CONSTRAINT ride_responses_status_check
        CHECK (status IN ('pending', 'accepted', 'declined', 'removed', 'cancelled'));
END $$;

CREATE INDEX IF NOT EXISTS idx_ride_posts_community_departure
    ON ride_posts (community_id, departure_time);

CREATE INDEX IF NOT EXISTS idx_ride_responses_post_id
    ON ride_responses (post_id);

-- Pre-seeded ride offer in com_a (idempotent)
INSERT INTO ride_posts (
    community_id,
    author_id,
    post_type,
    origin,
    destination,
    departure_time,
    seats_total,
    seats_available,
    status,
    notes
)
SELECT
    c.id,
    u.id,
    'offer',
    'Technion Main Gate',
    'Tel Aviv Savidor Center',
    CURRENT_TIMESTAMP + INTERVAL '2 days',
    3,
    3,
    'open',
    'Leaving right after morning lecture'
FROM communities c, users u
WHERE c.name = 'com_a'
  AND u.email = 'testa@campus.technion.ac.il'
  AND NOT EXISTS (
      SELECT 1
      FROM ride_posts rp
      WHERE rp.community_id = c.id
        AND rp.author_id = u.id
        AND rp.origin = 'Technion Main Gate'
        AND rp.destination = 'Tel Aviv Savidor Center'
  );

-- Pre-seeded ride request in com_a (idempotent)
INSERT INTO ride_posts (
    community_id,
    author_id,
    post_type,
    origin,
    destination,
    departure_time,
    seats_total,
    seats_available,
    status,
    notes
)
SELECT
    c.id,
    u.id,
    'request',
    'Hof HaCarmel Station',
    'Technion Taub Building',
    CURRENT_TIMESTAMP + INTERVAL '3 days',
    1,
    1,
    'open',
    'Flexible by 15 minutes'
FROM communities c, users u
WHERE c.name = 'com_a'
  AND u.email = 'testa@campus.technion.ac.il'
  AND NOT EXISTS (
      SELECT 1
      FROM ride_posts rp
      WHERE rp.community_id = c.id
        AND rp.author_id = u.id
        AND rp.origin = 'Hof HaCarmel Station'
        AND rp.destination = 'Technion Taub Building'
  );
