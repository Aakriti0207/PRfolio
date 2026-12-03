import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  gitHubAccount: { findUnique: vi.fn(), upsert: vi.fn() },
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: { user: mocks.user, gitHubAccount: mocks.gitHubAccount },
}));
vi.mock("../src/services/crypto.service", () => ({ encrypt: (value: string) => `encrypted:${value}` }));

import { upsertGitHubUser } from "../src/services/auth.service";

const profile = {
  id: 154980682,
  login: "KunjShah95",
  name: "Kunj Shah",
  avatar_url: "https://avatars.example.test/kunj",
  bio: null,
  location: "Ahmedabad",
  blog: null,
};

describe("GitHub identity resolution", () => {
  beforeEach(() => {
    mocks.user.findUnique.mockReset();
    mocks.user.create.mockReset();
    mocks.user.update.mockReset();
    mocks.gitHubAccount.findUnique.mockReset();
    mocks.gitHubAccount.upsert.mockReset();
    mocks.gitHubAccount.upsert.mockResolvedValue({});
  });

  it("updates the existing account by GitHub ID when the username changed", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ userId: "user-1" });
    mocks.user.findUnique.mockResolvedValue({ id: "user-1", githubUsername: "old-login" });
    mocks.user.update.mockResolvedValue({ id: "user-1", githubUsername: "KunjShah95" });

    const user = await upsertGitHubUser(profile, "token");

    expect(mocks.user.findUnique).toHaveBeenCalledWith({ where: { id: "user-1" } });
    expect(mocks.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: expect.objectContaining({ githubUsername: "KunjShah95", displayName: "Kunj Shah" }),
    });
    expect(mocks.user.create).not.toHaveBeenCalled();
    expect(user.id).toBe("user-1");
    expect(mocks.gitHubAccount.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "user-1" },
      update: expect.objectContaining({ githubId: "154980682", githubUsername: "KunjShah95" }),
    }));
  });

  it("falls back to the username for accounts linked before GitHub IDs were stored", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue(null);
    mocks.user.findUnique.mockResolvedValue({ id: "user-2", githubUsername: "KunjShah95" });
    mocks.user.update.mockResolvedValue({ id: "user-2", githubUsername: "KunjShah95" });

    await upsertGitHubUser(profile, "token");

    expect(mocks.user.findUnique).toHaveBeenCalledWith({ where: { githubUsername: "KunjShah95" } });
    expect(mocks.user.update).toHaveBeenCalled();
  });

  it("creates a user on first sign-in", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue(null);
    mocks.user.findUnique.mockResolvedValue(null);
    mocks.user.create.mockResolvedValue({ id: "user-3", githubUsername: "KunjShah95" });

    await upsertGitHubUser(profile, "token");

    expect(mocks.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ githubUsername: "KunjShah95", profileSlug: "KunjShah95" }),
    });
    expect(mocks.gitHubAccount.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-3" } }));
  });
});
