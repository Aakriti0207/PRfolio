import type { MetadataRoute } from "next";
import { getPublishedProfiles } from "../lib/api";
import { absoluteUrl } from "../lib/site";

// The published-profile list changes slowly, so a short ISR window is enough and keeps crawler traffic cheap.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    {
      url: absoluteUrl("/"),
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];

  try {
    const profiles = await getPublishedProfiles();
    for (const profile of profiles) {
      const lastModified = new Date(profile.updatedAt);
      entries.push({
        url: absoluteUrl(`/${encodeURIComponent(profile.profileSlug)}`),
        lastModified: Number.isNaN(lastModified.getTime()) ? undefined : lastModified,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  } catch {
    // A backend outage must not take the sitemap down with it; the landing page entry still resolves.
  }

  return entries;
}
