# Ah-Slap! — Community Carpooling Platform (MVP Skeleton)

Monorepo skeleton for **Ah-Slap!** (React + TypeScript frontend, Node.js + Express 5 + TypeScript backend, PostgreSQL database).

See [DESIGN.md](./DESIGN.md) for the full architectural explanation, database comparison, Ubuntu faculty server setup guide, and 6-day / 8-person work plan.

---

## Project Structure

```text
.
├── .github/workflows/ci.yml   # GitHub Actions CI (Postgres 16 + Server & Client checks)
├── db/
│   └── init.sql               # PostgreSQL starter schema & seeded test user
├── deploy/
│   ├── nginx-ahslap.conf      # Nginx reverse-proxy config (/ -> static UI, /api/ -> Node)
│   └── deploy.sh              # One-command Ubuntu server redeploy script
├── server/                    # Node.js + Express 5 + TypeScript REST API
│   ├── jest.config.js
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   ├── src/
│   │   ├── app.ts             # Express app & routes (imported by index.ts and Supertest)
│   │   ├── index.ts           # HTTP server entrypoint
│   │   ├── db.ts              # PostgreSQL connection pool
│   │   ├── routes/users.ts    # Stubs for Task C1 (POST /) & Task C2 (POST /login)
│   │   ├── scripts/initDb.ts  # Cross-platform SQL schema runner
│   │   └── types/user.ts      # Standardized camelCase DTO interfaces
│   └── tests/
│       └── health.test.ts     # Starter Jest + Supertest integration test
└── client/                    # React 18 + Vite + TypeScript + Vitest SPA
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts         # Proxies /api -> 127.0.0.1:3001 in local dev + Vitest config
    └── src/
        ├── App.tsx            # Routes (/login, /register, /dashboard)
        ├── App.test.tsx       # Starter Vitest + React Testing Library smoke test
        ├── services/api.ts    # Stubbed fetch wrappers (Task C1 & C2)
        └── pages/             # LoginPage, RegisterPage, DashboardPage placeholders
```

---

## Local Development Quickstart

### Prerequisites
- **Node.js 20 or 22 LTS** (`node -v` and `npm -v`)
- **PostgreSQL 15+** running locally on port `5432`

### 1. Create Local Database
In `psql` or pgAdmin, create the local user and database:
```sql
CREATE USER ahslap_user WITH PASSWORD 'local_dev_password';
CREATE DATABASE ahslap_db OWNER ahslap_user;
```

### 2. Start Backend (`server/`)
```bash
cd server
cp .env.example .env
# Edit .env and set DATABASE_URL=postgres://ahslap_user:local_dev_password@127.0.0.1:5432/ahslap_db
npm install
npm run db:init
npm run dev
```
Backend runs at `http://127.0.0.1:3001` (check `http://127.0.0.1:3001/api/health`).

### 3. Start Frontend (`client/`)
Open a second terminal:
```bash
cd client
npm install
npm run dev
```
Frontend runs at `http://localhost:5173` and automatically proxies `/api/*` requests to `http://127.0.0.1:3001`.

> **Important Day-1 Step for Pair A:** Once `npm install` finishes in both `server/` and `client/`, commit both generated `package-lock.json` files so GitHub Actions uses deterministic `npm ci` builds.

---

## Running Tests & Production Build Checks

```bash
# Backend (requires PostgreSQL running & DATABASE_URL configured in server/.env)
cd server
npm run build
npm test

# Frontend
cd ../client
npm run build
npm test
```

---

## Git Workflow (Summary)
- **`main`**: Production-ready code matching the live Ubuntu faculty server.
- **`develop`**: Daily team integration branch.
- **`feature/<task>-<topic>`**: Short-lived branches per task (e.g., `feature/c1-register-ui`, `feature/c2-login-api`).
- Open Pull Requests into `develop`; require **1 teammate review** and a green **CI Build and Test** check before merging.
