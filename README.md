# PRfolio

PRfolio turns your GitHub pull requests into a living open-source portfolio.

## Project layout

- `frontend/` contains the Next.js application.
- `backend/` contains the separate Express, TypeScript, Prisma, and GitHub OAuth API.

See [backend/README.md](./backend/README.md) for backend environment variables, OAuth callback configuration, database migrations, and the API contract.

## Prerequisites

- Node.js 22 or newer
- PostgreSQL 16 (or Docker, see below)
- A GitHub OAuth application for local sign-in

## Local development

1. Start PostgreSQL. With Docker installed:

   ```bash
   docker compose up -d postgres
   ```

   Without Docker, create a database matching `DATABASE_URL` manually.

2. Configure and start the backend:

   ```bash
   cd backend
   npm ci
   cp .env.example .env
   # Fill in the GitHub OAuth credentials, SESSION_SECRET, and TOKEN_ENCRYPTION_KEY.
   npx prisma migrate dev
   npm run dev
   ```

   The API listens on [http://localhost:4000](http://localhost:4000). Its health endpoint is `GET /api/health`.

3. Configure and start the frontend:

   ```bash
   cd frontend
   npm ci
   cp .env.local.example .env.local
   npm run dev
   ```

   The app is available at [http://localhost:3000](http://localhost:3000).

### Frontend environment

The frontend reads the backend URL from `NEXT_PUBLIC_API_URL`:

```bash
NEXT_PUBLIC_API_URL=http://localhost:4000/api
```

The frontend sends requests with credentials enabled so the backend's HTTP-only session cookie is used. Never put GitHub tokens or backend secrets in frontend environment variables.

## Continuous integration

[`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs on every pull request and on pushes to `main`:

- **Backend**: `npm ci` → `prisma generate` → type-check → build → tests.
- **Frontend**: `npm ci` → type-check → lint → production build.

Both jobs use Node.js 22 and need no database or live backend: the backend tests mock Prisma and GitHub, and the frontend build tolerates an unavailable API.

## Docker

A Compose file provides the development database:

```bash
docker compose up -d postgres
```

Application images are also provided:

```bash
# Backend
docker build -t prfolio-backend ./backend
docker run --env-file backend/.env -p 4000:4000 prfolio-backend

# Frontend
docker build -t prfolio-frontend ./frontend \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000/api
docker run -p 3000:3000 prfolio-frontend
```

Run `npx prisma migrate deploy` against the target database before starting the backend container. Both images run as an unprivileged user.

## Useful commands

```bash
# Backend
cd backend
npm run lint     # tsc --noEmit over src and tests
npm test         # vitest, fully offline
npm run build    # compile to dist/
npm start        # run the compiled server

# Frontend
cd frontend
npx tsc --noEmit
npm run lint
npm run build
npm start
```
