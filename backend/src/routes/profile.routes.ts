import { Router } from "express";
import { profile, publishedProfiles } from "../controllers/profile.controller";

export const profileRouter = Router();
// Declared before `/:slug` so the sitemap feed is not read as a public profile named "published".
profileRouter.get("/published", publishedProfiles);
profileRouter.get("/:slug", profile);
