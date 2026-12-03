import type { Request, Response } from "express";
import { AppError } from "../middleware/error.middleware";
import { getPublicProfile, listPublishedProfiles } from "../services/profile.service";
import { publicProfileQuerySchema } from "../schemas/validation.schemas";

export async function profile(req: Request, res: Response) {
  const slug = typeof req.params.slug === "string" ? req.params.slug : req.params.slug[0];
  const { page, limit } = publicProfileQuerySchema.parse(req.query);
  const result = await getPublicProfile(slug, { page, limit });
  if (!result) throw new AppError(404, "PROFILE_NOT_FOUND", "Public profile not found");
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.json({ success: true, data: result });
}

// Feeds the frontend sitemap. Only the slug and last-updated time are exposed, and only for published profiles.
export async function publishedProfiles(_req: Request, res: Response) {
  const profiles = await listPublishedProfiles();
  res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
  res.json({ success: true, data: profiles });
}
