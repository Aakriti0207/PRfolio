import { ImageResponse } from "next/og";
import { getPublicProfile, type ApiPublicProfile } from "../../lib/api";
import { profileDescription, profileDisplayName } from "../../lib/profile";

export const alt = "PRfolio open-source profile card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Avatars are remote; satori will not fetch them itself, so embed the bytes when the fetch succeeds and fall back
// to initials when it does not. A slow avatar host must never block the card for longer than a moment.
async function loadAvatar(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "image/png";
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

function initials(name: string) {
  const value = name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  return value || "PR";
}

function clamp(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text;
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let profile: ApiPublicProfile | null = null;
  try {
    profile = await getPublicProfile(slug, { page: 1, limit: 1 });
  } catch {
    profile = null;
  }

  const name = profile ? profileDisplayName(profile, slug) : slug;
  const handle = profile ? `@${profile.githubUsername}` : "PRfolio";
  const bio = profile
    ? clamp(profileDescription(profile, slug), 150)
    : "Your open-source story, beautifully told.";
  const total = profile?.total ?? 0;
  const avatar = await loadAvatar(profile?.avatarUrl ?? null);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(135deg, #0b0e11 0%, #101a13 58%, #0b0e11 100%)",
          color: "#e6edf3",
          padding: 64,
          position: "relative",
        }}
      >
        <div style={{ position: "absolute", left: 0, top: 0, width: 10, height: 630, background: "#39d353" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 12,
                background: "#39d353",
                color: "#08130b",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 22,
                fontWeight: 800,
              }}
            >
              PR
            </div>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: -0.6 }}>PRfolio</div>
            <div style={{ display: "flex", marginLeft: "auto", fontSize: 22, color: "#7f8c98" }}>prfolio</div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 40, minWidth: 0 }}>
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatar}
                width={172}
                height={172}
                alt=""
                style={{ borderRadius: "50%", border: "4px solid #2a3d30", objectFit: "cover" }}
              />
            ) : (
              <div
                style={{
                  width: 172,
                  height: 172,
                  borderRadius: "50%",
                  border: "4px solid #2a3d30",
                  background: "#18241d",
                  color: "#8ed7a0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 58,
                  fontWeight: 700,
                }}
              >
                {initials(name)}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0, maxWidth: 790 }}>
              <div style={{ display: "flex", fontSize: 64, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>{clamp(name, 34)}</div>
              <div style={{ display: "flex", fontSize: 28, color: "#8ed7a0" }}>{handle}</div>
              <div style={{ display: "flex", fontSize: 26, color: "#9aa5af", lineHeight: 1.35 }}>{bio}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", fontSize: 24, color: "#7f8c98" }}>
            <span>{total} open-source {total === 1 ? "pull request" : "pull requests"}</span>
            <span style={{ display: "flex", marginLeft: "auto", color: "#5f6b77" }}>prfolio.app/{clamp(slug, 28)}</span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
