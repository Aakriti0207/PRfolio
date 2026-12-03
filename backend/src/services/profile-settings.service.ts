import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import type { z } from "zod";
import type { updateProfileSchema } from "../schemas/validation.schemas";

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// Slugs that would shadow a real route or look official.
const RESERVED_SLUGS = new Set([
  "admin", "api", "app", "dashboard", "login", "logout", "me", "new", "profile",
  "public", "settings", "signin", "signout", "signup", "support", "www",
  "_next", "favicon.ico", "manifest.json", "robots.txt", "sitemap.xml",
]);

export const profileSettingsSelect = {
  id: true,
  githubUsername: true,
  displayName: true,
  avatarUrl: true,
  bio: true,
  location: true,
  website: true,
  profileSlug: true,
  isPublished: true,
  contributionGraphVisible: true,
} satisfies Prisma.UserSelect;

export function getMyProfile(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: profileSettingsSelect });
}

// Accepts "example.com" as well as a full URL, stores a canonical https URL, and treats blank input as "no website".
export function normalizeWebsite(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new AppError(400, "INVALID_WEBSITE", "Website must be a valid URL");
  }
  if (!url.hostname.includes(".") || !/^https?:$/.test(url.protocol)) {
    throw new AppError(400, "INVALID_WEBSITE", "Website must be a valid URL");
  }
  return url.toString().replace(/\/$/, "");
}

function nullableText(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function updateMyProfile(userId: string, input: UpdateProfileInput) {
  const data: Prisma.UserUpdateInput = {};
  if (input.displayName !== undefined) data.displayName = nullableText(input.displayName);
  if (input.bio !== undefined) data.bio = nullableText(input.bio);
  if (input.location !== undefined) data.location = nullableText(input.location);
  if (input.website !== undefined) data.website = normalizeWebsite(input.website);
  if (input.contributionGraphVisible !== undefined) data.contributionGraphVisible = input.contributionGraphVisible;

  if (input.profileSlug !== undefined) {
    const slug = input.profileSlug.toLowerCase();
    if (RESERVED_SLUGS.has(slug)) throw new AppError(400, "SLUG_RESERVED", "That profile URL is reserved");
    const taken = await prisma.user.findFirst({
      where: { profileSlug: { equals: slug, mode: "insensitive" }, NOT: { id: userId } },
      select: { id: true },
    });
    if (taken) throw new AppError(409, "SLUG_TAKEN", "That profile URL is already in use");
    data.profileSlug = slug;
  }

  try {
    return await prisma.user.update({ where: { id: userId }, data, select: profileSettingsSelect });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "P2002") throw new AppError(409, "SLUG_TAKEN", "That profile URL is already in use");
    if (code === "P2025") throw new AppError(404, "USER_NOT_FOUND", "User not found");
    throw error;
  }
}
