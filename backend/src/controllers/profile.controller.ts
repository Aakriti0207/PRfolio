import type { Request, Response } from "express";
import { AppError } from "../middleware/error.middleware";
import { getPublicProfile } from "../services/profile.service";
import { getMyProfile, updateMyProfile } from "../services/profile-settings.service";
import { updateProfileSchema } from "../schemas/validation.schemas";

function requireUserId(req: Request & { userId?: string }) {
  if (!req.userId) throw new AppError(401, "UNAUTHENTICATED", "Authentication required");
  return req.userId;
}

export async function profile(req: Request, res: Response) {
  const slug = typeof req.params.slug === "string" ? req.params.slug : req.params.slug[0];
  const result = await getPublicProfile(slug);
  if (!result) throw new AppError(404, "PROFILE_NOT_FOUND", "Public profile not found");
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.json({ success: true, data: result });
}

export async function myProfile(req: Request & { userId?: string }, res: Response) {
  const user = await getMyProfile(requireUserId(req));
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
  res.json({ success: true, data: user });
}

export async function updateMyProfileSettings(req: Request & { userId?: string }, res: Response) {
  const userId = requireUserId(req);
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "INVALID_PROFILE", "Invalid profile settings", parsed.error.issues);
  const user = await updateMyProfile(userId, parsed.data);
  res.json({ success: true, data: user });
}
