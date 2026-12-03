// Single source of truth for the canonical site origin. Set NEXT_PUBLIC_SITE_URL in production so canonical URLs,
// sitemap entries, and Open Graph links use the live domain instead of the development fallback.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export const SITE_NAME = "PRfolio";
export const SITE_TAGLINE = "Your open-source story, beautifully told";
export const SITE_DESCRIPTION = "A living portfolio for your GitHub pull requests and open-source contributions.";

export function absoluteUrl(path: string) {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
