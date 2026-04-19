# Beauty Salon SaaS (monorepo)

Production-oriented stack: **React + Vite**, **Express + TypeScript**, **PostgreSQL + Prisma**, **Socket.IO**, **JWT auth**, **Docker Compose**.

## Quick start (Docker)

1. Copy environment file:

   `cp .env.example .env`

   Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` to long random strings (32+ characters).

2. Start Postgres, API, and web UI:

   `docker compose up --build`

3. Open **http://localhost:8080** (nginx → SPA; `/api` and `/socket.io` proxy to the API). The API container runs `prisma migrate deploy` on startup, so the schema is applied automatically.

4. Seed demo data (optional):

   - **Inside the stack** (after containers are healthy):  
     `docker compose exec api pnpm exec tsx prisma/seed.ts`
   - **From the host** (Node + `pnpm install` at repo root, Postgres reachable on `localhost:5432`):  
     `pnpm db:seed`

Demo login (after seed): tenant slug `demo-salon`, email `admin@demo.com`, password `Demo123!`.

## Local development (no Docker)

1. Start PostgreSQL (or use Docker only for Postgres: `docker compose up postgres -d`).

2. `pnpm install` at repo root.

3. `cp .env.example .env` and set `DATABASE_URL` to your Postgres instance.

4. `pnpm db:migrate` then `pnpm db:seed`.

5. Terminal A: `pnpm --filter @beauty-salon/backend dev` (API on **4000**).

6. Terminal B: `pnpm --filter @beauty-salon/frontend dev` (Vite on **5173**, proxies `/api` to **4000**).

## Optional Redis (rate-limit / cache later)

`docker compose -f docker-compose.yml -f docker-compose.redis.yml up`

Set `REDIS_URL` in `.env` when you add Redis-backed features.

## Production deployment (summary)

- **API**: deploy `apps/backend` Docker image (or Node on **Railway** / **Render**); set `DATABASE_URL`, JWT secrets, `STRIPE_*`, `CORS_ORIGIN`, optional `REDIS_URL`.
- **Web**: static `apps/frontend/dist` behind CDN or **Vercel**; point `VITE_API_URL` at public API or same-origin `/api` behind nginx.
- **Database**: managed PostgreSQL; run `pnpm exec prisma migrate deploy` on release.
- **CI**: GitHub Actions workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs `pnpm audit --audit-level=high`, migrate, build, and tests. Address reported advisories or pin overrides deliberately.
- **Backend integration tests** (Supertest + Postgres): enabled when `CI=true` (GitHub Actions) or `RUN_DB_INTEGRATION=1` locally with Postgres and `pnpm exec prisma migrate deploy`.
- **Sentry**: set `SENTRY_DSN` and add `@sentry/node` when you want full tracing (hook is described in [`apps/backend/src/instrument/sentry.ts`](apps/backend/src/instrument/sentry.ts)).

## Database schema (greenfield)

- Migrations are **squashed** into a single baseline: [`prisma/migrations/20260423120000_init_schema/migration.sql`](prisma/migrations/20260423120000_init_schema/migration.sql) (full DDL from an empty database to the current [`prisma/schema.prisma`](prisma/schema.prisma)). Prisma does **not** put row data (`INSERT`s) in migrations; that belongs in [`prisma/seed.ts`](prisma/seed.ts) (e.g. default `PlatformPlan` catalog + demo tenant).
- After PostgreSQL is running, apply it with `pnpm db:migrate` (`prisma migrate deploy`) so `_prisma_migrations` stays in sync, then `pnpm db:seed` if you want demo data and catalog rows.
- For local-only prototyping without using migration files, you can use `pnpm db:push` instead (syncs the schema directly; not a substitute for versioned deploys in production).

## Workspace layout

- `apps/frontend` — React SPA  
- `apps/backend` — REST + Socket.IO  
- `packages/types`, `packages/utils` — shared code  
- `prisma` — schema and migrations  
