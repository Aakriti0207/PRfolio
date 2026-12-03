import { Router } from "express";
import { myProfile, profile, updateMyProfileSettings } from "../controllers/profile.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { requireTrustedOrigin } from "../middleware/csrf.middleware";

export const profileRouter = Router();
// `/me` is declared before `/:slug` so it is not interpreted as a public profile slug.
profileRouter.get("/me", requireAuth, myProfile);
profileRouter.patch("/me", requireTrustedOrigin, requireAuth, updateMyProfileSettings);
profileRouter.get("/:slug", profile);
