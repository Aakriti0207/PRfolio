import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, type ApiPublicProfile } from "../../lib/api";
import { getProfileForPage, profileDescription, profileDisplayName, profileJsonLd } from "../../lib/profile";
import PublicProfile from "../../components/public/PublicProfile";

// The profile header and first page of featured pull requests are server-rendered, so the initial HTML already
// contains the content instead of a spinner. Interactive pagination is handled by the client component, which asks
// the API for one page at a time while keeping the owner's saved order.

type Props = { params: Promise<{ slug: string }> };

type ProfileLookup =
  | { profile: ApiPublicProfile; error: ""; missing: false }
  | { profile: null; error: string; missing: boolean };

async function loadProfile(slug: string): Promise<ProfileLookup> {
  try {
    return { profile: await getProfileForPage(slug), error: "", missing: false };
  } catch (reason) {
    // A published profile that does not exist is a real 404; a backend outage is a retryable error we render inline.
    const missing = reason instanceof ApiError && reason.status === 404;
    return {
      profile: null,
      error: missing ? "" : reason instanceof Error ? reason.message : "This profile is not available.",
      missing,
    };
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { profile, missing } = await loadProfile(slug);
  if (!profile) {
    return {
      title: missing ? "Profile not found" : "Profile temporarily unavailable",
      robots: { index: false, follow: false },
    };
  }
  const name = profileDisplayName(profile, slug);
  const description = profileDescription(profile, slug);
  const path = `/${encodeURIComponent(slug)}`;
  return {
    title: `${name} (@${profile.githubUsername})`,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "profile",
      title: `${name} — open-source contributions`,
      description,
      url: path,
      siteName: "PRfolio",
    },
    twitter: {
      card: "summary_large_image",
      title: `${name} (@${profile.githubUsername})`,
      description,
    },
  };
}

export default async function PublicProfilePage({ params }: Props) {
  const { slug } = await params;
  const { profile, error, missing } = await loadProfile(slug);
  if (missing) notFound();
  if (!profile) return <PublicProfile slug={slug} initialProfile={null} error={error} />;
  // Escaping "<" keeps a profile bio from closing the script element early.
  const jsonLd = JSON.stringify(profileJsonLd(profile, slug)).replace(/</g, "\\u003c");
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <PublicProfile slug={slug} initialProfile={profile} error="" />
    </>
  );
}
