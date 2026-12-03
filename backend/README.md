# PRfolio backend

The backend is an Express and TypeScript API backed by PostgreSQL and Prisma. It owns GitHub OAuth, sessions, synchronization, private PR management, and public profiles.

## Setup

1. Copy `.env.example` to `.env` and set every value. `TOKEN_ENCRYPTION_KEY` must be 64 hexadecimal characters.
2. Install dependencies with `npm install`.
3. Generate Prisma Client and create the database schema:

```bash
npm run prisma:generate
npx prisma migrate dev --name init
```

4. Start development with `npm run dev`, or build and start with `npm run build && npm start`.

GitHub OAuth callback: `http://localhost:4000/api/auth/github/callback`. Configure this exact callback URL in the GitHub OAuth application. The frontend must send `credentials: "include"` for API requests.

## API

All JSON responses use `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code": "...", "message": "..." } }`.

- `GET /api/health`
- `GET /api/auth/github`, `GET /api/auth/github/callback`, `GET /api/auth/me`, `POST /api/auth/logout`
- `POST /api/github/sync`
- `GET /api/prs`, `GET /api/prs/:id`, `PATCH /api/prs/:id`, `GET /api/prs/stats`
- `GET /api/profile/:slug`

Private routes use an HTTP-only session cookie and enforce ownership server-side. Public profiles never return hidden PRs or credentials.

`GET /api/profile/:slug` returns the profile, the stored contribution calendar passed to the heatmap, and `lastSyncedAt`,
the timestamp of the most recent successful calendar sync (`null` when the graph is hidden or never synced).

## Contribution calendar refresh

Published profiles with `contributionGraphVisible` turned on are refreshed by a scheduled job instead of waiting for a
public profile view. The job lives in `src/jobs/contribution-sync.job.ts` and is started from `src/server.ts`:

- It refreshes once on startup and then ticks hourly, asking `refreshEligibleProfiles()` to sync any eligible profile
  whose last successful sync is older than `CONTRIBUTION_REFRESH_MS` (24 hours), so each profile syncs about once a day.
- A profile that is unpublished, has the graph hidden, or synced recently is skipped without calling GitHub.
- Each calendar write runs in one Prisma transaction. A failed run rolls back and keeps the last complete calendar, logs
  the failure reason (never the token), and backs off before retrying so GitHub rate limits are respected.
- Manual **Sync GitHub** (`POST /api/github/sync`) still works the same way and reuses the same `syncContributions()`.

The scheduler is in-process, so run the API as a single instance, or make sure only one instance performs the refresh in
a multi-instance deployment. To schedule refreshes outside the process instead, stop starting the job and invoke
`refreshEligibleProfiles()` from your platform's cron/worker entry point.

