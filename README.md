This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Project layout

- `frontend/` contains the existing Next.js application.
- `backend/` contains the separate Express, TypeScript, Prisma, and GitHub OAuth API.

See [backend/README.md](./backend/README.md) for backend setup, environment variables, OAuth callback configuration, database migrations, and the API contract.

## Local frontend API configuration

The frontend reads the backend URL from `NEXT_PUBLIC_API_URL`. Copy
[`frontend/.env.local.example`](./frontend/.env.local.example) to
`frontend/.env.local` for local development:

```bash
NEXT_PUBLIC_API_URL=http://localhost:4000/api
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

`NEXT_PUBLIC_SITE_URL` is the canonical origin used by per-profile `<link rel="canonical">`, Open Graph tags,
`robots.txt`, and `sitemap.xml`. Set it to the public origin (for example `https://prfolio.app`) in production;
otherwise those URLs point at `http://localhost:3000`.

The frontend sends requests with credentials enabled so the backend's HTTP-only
session cookie is used. Never put GitHub tokens or backend secrets in frontend
environment variables.

## SEO, sharing, and accessibility

- Each published profile has server-rendered `<title>`, description, canonical URL, Open Graph, and Twitter card
  metadata built from the owner's name, handle, and bio.
- `/<slug>/opengraph-image` generates a 1200x630 share card with the avatar (when it can be fetched), name, bio,
  and pull request count. It falls back to initials if the avatar host is slow or unreachable.
- `ProfilePage`/`Person` JSON-LD is embedded in the profile HTML so search engines can identify the page as a
  person's portfolio.
- `sitemap.xml` lists the landing page plus every published profile via `GET /api/profile/published`, revalidated
  every few minutes. `robots.txt` allows public pages and disallows `/dashboard` and `/api/`.
- A missing or unpublished profile returns a real `404` instead of a `200` error page.
- The public profile uses landmark elements, a skip link, labelled sections, `<time>` elements, descriptive
  link text for new tabs, and a single labelled image for the contribution heatmap instead of 365 focusable cells.
  Missing calendar days still render as "no data" rather than as confirmed zero-activity days.
- `manifest.json` includes an SVG app icon for installable PWA use.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
