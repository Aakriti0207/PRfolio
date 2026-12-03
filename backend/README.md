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

## GitHub synchronization

`POST /api/github/sync` refreshes pull requests and the contribution calendar in parallel. The response reports what was written and includes `warnings` when only one half succeeded; the request fails with 502 only when both halves fail.

- Every GitHub request is bounded by a 15 second timeout. Transient failures (5xx, 429, secondary rate limits) are retried up to 3 attempts with a short bounded backoff, honouring `Retry-After` / `x-ratelimit-reset` when the reset is close enough to wait for.
- Pull request details are fetched with bounded concurrency (5 at a time). The base repository is read from the details response, so a sync makes one request per pull request instead of two.
- Syncs are incremental: the search response carries `updated_at`, and pull requests whose stored `updated_at` has not changed skip the details request entirely.
- A complete sync marks stored pull requests that GitHub no longer returns as `unavailable` instead of deleting them, which preserves featured/hidden/order curation. Unavailable pull requests are excluded from the dashboard, stats, and the public profile.
- The contribution calendar is written in a single transaction, so a failed run keeps the last complete calendar.
