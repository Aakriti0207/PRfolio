import { getPublicProfile, type ApiPublicProfile } from "../../lib/api";
import PublicProfile from "../../components/public/PublicProfile";

// Server-render the profile header and first page of featured pull requests so the initial HTML already contains
// them instead of showing a spinner until a client-side fetch resolves. Interactive pagination is handled by the
// client component, which asks the API for one page at a time while keeping the owner's saved order.
const FIRST_PAGE_LIMIT = 8;

export default async function PublicProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let initialProfile: ApiPublicProfile | null = null;
  let error = "";
  try {
    initialProfile = await getPublicProfile(slug, { page: 1, limit: FIRST_PAGE_LIMIT });
  } catch (reason) {
    error = reason instanceof Error ? reason.message : "This profile is not available.";
  }
  return <PublicProfile slug={slug} initialProfile={initialProfile} error={error} />;
}
