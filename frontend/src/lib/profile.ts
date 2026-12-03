import { cache } from "react";
import { getPublicProfile, type ApiPublicProfile } from "./api";
import { absoluteUrl } from "./site";

// The first page of featured pull requests is shared by generateMetadata and the page body. React's cache keeps
// that to a single backend request per render, which matters because the public profile is fully dynamic.
export const PUBLIC_PROFILE_PAGE_SIZE = 8;

export const getProfileForPage = cache((slug: string): Promise<ApiPublicProfile> =>
  getPublicProfile(slug, { page: 1, limit: PUBLIC_PROFILE_PAGE_SIZE }),
);

export function profileDisplayName(profile: ApiPublicProfile, fallback: string) {
  return profile.displayName?.trim() || profile.githubUsername || fallback;
}

export function profileDescription(profile: ApiPublicProfile, fallback: string) {
  const name = profileDisplayName(profile, fallback);
  const bio = profile.bio?.trim();
  if (bio) return bio.length > 180 ? `${bio.slice(0, 177)}...` : bio;
  return `${name}'s open-source pull requests and GitHub contribution activity, presented with PRfolio.`;
}

// ProfilePage/Person structured data helps search engines understand that this URL is a person's portfolio rather
// than a generic page. Values are plain strings; the caller escapes the serialized result before embedding it.
export function profileJsonLd(profile: ApiPublicProfile, slug: string) {
  const sameAs = [`https://github.com/${profile.githubUsername}`];
  if (profile.website) sameAs.push(profile.website);
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: absoluteUrl(`/${encodeURIComponent(slug)}`),
    mainEntity: {
      "@type": "Person",
      name: profileDisplayName(profile, slug),
      alternateName: profile.githubUsername,
      description: profileDescription(profile, slug),
      ...(profile.avatarUrl ? { image: profile.avatarUrl } : {}),
      ...(profile.location ? { homeLocation: profile.location } : {}),
      sameAs,
    },
  };
}
