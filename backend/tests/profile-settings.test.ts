import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  session: { findUnique: vi.fn() },
}));

vi.mock("../src/lib/prisma", () => ({ prisma: mocks }));

import { app } from "../src/app";
import { AppError } from "../src/middleware/error.middleware";
import { normalizeWebsite, updateMyProfile } from "../src/services/profile-settings.service";

const settings = {
  id: "user-1",
  githubUsername: "kunj",
  displayName: "Kunj",
  avatarUrl: null,
  bio: null,
  location: null,
  website: null,
  profileSlug: "kunj",
  isPublished: true,
  contributionGraphVisible: true,
};

function signedIn() {
  mocks.session.findUnique.mockResolvedValue({ userId: "user-1", expiresAt: new Date(Date.now() + 60_000) });
}

describe("website normalization", () => {
  it("adds a scheme, drops a trailing slash, and treats blank input as null", () => {
    expect(normalizeWebsite("example.com")).toBe("https://example.com");
    expect(normalizeWebsite("https://example.com/")).toBe("https://example.com");
    expect(normalizeWebsite("http://example.com/portfolio")).toBe("http://example.com/portfolio");
    expect(normalizeWebsite("   ")).toBeNull();
    expect(normalizeWebsite(null)).toBeNull();
  });

  it("rejects values that are not a usable web URL", () => {
    expect(() => normalizeWebsite("not a url")).toThrowError(AppError);
    expect(() => normalizeWebsite("ftp://example.com")).toThrowError(AppError);
  });
});

describe("profile settings service", () => {
  beforeEach(() => {
    mocks.user.findFirst.mockReset();
    mocks.user.findUnique.mockReset();
    mocks.user.update.mockReset();
  });

  it("clears blank optional fields and normalizes the website", async () => {
    mocks.user.update.mockResolvedValue(settings);

    await updateMyProfile("user-1", { displayName: "  ", bio: "", location: " Ahmedabad ", website: "kunj.dev" });

    expect(mocks.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { displayName: null, bio: null, location: "Ahmedabad", website: "https://kunj.dev" },
      select: expect.objectContaining({ profileSlug: true, contributionGraphVisible: true }),
    });
  });

  it("lowercases a new profile slug and checks that it is free", async () => {
    mocks.user.findFirst.mockResolvedValue(null);
    mocks.user.update.mockResolvedValue(settings);

    await updateMyProfile("user-1", { profileSlug: "Kunj-Shah" });

    expect(mocks.user.findFirst).toHaveBeenCalledWith({
      where: { profileSlug: { equals: "kunj-shah", mode: "insensitive" }, NOT: { id: "user-1" } },
      select: { id: true },
    });
    expect(mocks.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { profileSlug: "kunj-shah" } }));
  });

  it("rejects reserved slugs before touching the database", async () => {
    await expect(updateMyProfile("user-1", { profileSlug: "admin" })).rejects.toMatchObject({ status: 400, code: "SLUG_RESERVED" });
    expect(mocks.user.findFirst).not.toHaveBeenCalled();
  });

  it("rejects a slug another user already owns", async () => {
    mocks.user.findFirst.mockResolvedValue({ id: "someone-else" });

    await expect(updateMyProfile("user-1", { profileSlug: "taken" })).rejects.toMatchObject({ status: 409, code: "SLUG_TAKEN" });
    expect(mocks.user.update).not.toHaveBeenCalled();
  });

  it("converts a Prisma unique violation into a friendly conflict", async () => {
    mocks.user.findFirst.mockResolvedValue(null);
    mocks.user.update.mockRejectedValue({ code: "P2002" });

    await expect(updateMyProfile("user-1", { profileSlug: "race" })).rejects.toMatchObject({ status: 409, code: "SLUG_TAKEN" });
  });
});

describe("profile settings API", () => {
  beforeEach(() => {
    mocks.user.findFirst.mockReset();
    mocks.user.findUnique.mockReset();
    mocks.user.update.mockReset();
    mocks.session.findUnique.mockReset();
  });

  it("requires authentication", async () => {
    const response = await request(app).patch("/api/profile/me").send({ bio: "hi" });
    expect(response.status).toBe(401);
  });

  it("returns the current settings", async () => {
    signedIn();
    mocks.user.findUnique.mockResolvedValue(settings);

    const response = await request(app).get("/api/profile/me").set("Cookie", "prfolio_session=token");

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(settings);
    expect(mocks.user.findUnique).toHaveBeenCalledWith({ where: { id: "user-1" }, select: expect.any(Object) });
  });

  it("rejects invalid payloads with validation details", async () => {
    signedIn();
    const response = await request(app)
      .patch("/api/profile/me")
      .set("Cookie", "prfolio_session=token")
      .send({ profileSlug: "a!" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_PROFILE");
    expect(Array.isArray(response.body.error.details)).toBe(true);
  });

  it("updates the profile", async () => {
    signedIn();
    mocks.user.update.mockResolvedValue({ ...settings, bio: "Shipping things" });

    const response = await request(app)
      .patch("/api/profile/me")
      .set("Cookie", "prfolio_session=token")
      .set("Origin", "http://localhost:3000")
      .send({ bio: "Shipping things" });

    expect(response.status).toBe(200);
    expect(response.body.data.bio).toBe("Shipping things");
    expect(mocks.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "user-1" } }));
  });

  it("returns 409 for a slug that is already taken", async () => {
    signedIn();
    mocks.user.findFirst.mockResolvedValue({ id: "someone-else" });

    const response = await request(app)
      .patch("/api/profile/me")
      .set("Cookie", "prfolio_session=token")
      .send({ profileSlug: "taken" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("SLUG_TAKEN");
  });
});
