"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ExternalLink, Link2, MapPin, GitMerge, GitPullRequest, XCircle } from "lucide-react";
import { getPublicProfile, type ApiContributionDay, type ApiPublicProfile } from "../../lib/api";
import { buildContributionWeeks, formatContributionDate, formatContributionTooltip, getContributionYear } from "../../lib/contributions";

const languageColors: Record<string, string> = { Rust: "#d48b4f", Dart: "#5ba9df", TypeScript: "#4b8cc8", JavaScript: "#d9b84b", Python: "#5b8fbd", Go: "#4dbea0" };
const formatDate = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const DESKTOP_PAGE_SIZE = 8;
const MOBILE_PAGE_SIZE = 6;
const CONTRIBUTION_VIEWPORT_QUERY = "(min-width: 640px)";
const CONTRIBUTION_WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CONTRIBUTION_LEVEL_COLORS: Record<number, string> = { 0: "#16181d", 1: "#0e4429", 2: "#006d32", 3: "#26a641", 4: "#39d353" };
const CONTRIBUTION_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const UNAVAILABLE_DAY_STYLE = { background: "transparent", boxShadow: "inset 0 0 0 1px #2a2f37" };

type PublicPullRequest = ApiPublicProfile["pullRequests"][number];

function Status({ state }: { state: PublicPullRequest["state"] }) {
  const Icon = state === "MERGED" ? GitMerge : state === "OPEN" ? GitPullRequest : XCircle;
  const label = state === "MERGED" ? "Merged" : state === "OPEN" ? "Open" : "Closed";
  return <span className={`public-status ${state.toLowerCase()}`}><Icon size={13} aria-hidden="true" />{label}</span>;
}

function getPaginationWindow(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const candidates = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1].filter((page) => page >= 1 && page <= totalPages));
  const pages = Array.from(candidates).sort((a, b) => a - b);
  const pageWindow: Array<number | "ellipsis"> = [];
  let previous: number | null = null;
  for (const page of pages) {
    if (previous !== null && page - previous > 1) pageWindow.push("ellipsis");
    pageWindow.push(page);
    previous = page;
  }
  return pageWindow;
}

function ContributionHeatmap({ contributions, lastSyncedAt }: { contributions: ApiContributionDay[]; lastSyncedAt: string | null }) {
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const day of contributions) map.set(day.date, day.contributionCount ?? 0);
    return map;
  }, [contributions]);
  // Days missing from the stored calendar are shown as unavailable rather than as a confirmed zero-activity day.
  const knownDates = useMemo(() => new Set(contributions.map((day) => day.date)), [contributions]);
  const year = useMemo(() => getContributionYear(contributions), [contributions]);
  const weeks = useMemo(() => buildContributionWeeks(year, counts), [year, counts]);
  const monthLabels = useMemo(() => {
    const labels: Array<{ week: number; month: string }> = [];
    const seenMonths = new Set<number>();
    for (let weekIndex = 0; weekIndex < weeks.length; weekIndex += 1) {
      const week = weeks[weekIndex];
      for (const cell of week.cells) {
        const parsed = cell ? new Date(`${cell.date}T00:00:00Z`) : null;
        if (cell && parsed && parsed.getUTCFullYear() === year && !seenMonths.has(parsed.getUTCMonth())) {
          seenMonths.add(parsed.getUTCMonth());
          labels.push({ week: weekIndex, month: CONTRIBUTION_MONTHS[parsed.getUTCMonth()] });
        }
      }
    }
    return labels;
  }, [weeks, year]);
  const totalContributions = useMemo(() => contributions.reduce((sum, day) => sum + (day.contributionCount ?? 0), 0), [contributions]);
  const heatmapColumns = useMemo(() => ["24px", ...weeks.map(() => "minmax(var(--hm-size), var(--hm-week-width))")].join(" "), [weeks]);

  if (contributions.length === 0) {
    return <div className="activity-empty">Contribution activity hasn&apos;t been synced yet.</div>;
  }

  // One labelled image is a far better screen-reader experience than 365 focusable cells. Individual cells keep
  // their native tooltips for pointer users but are hidden from the accessibility tree.
  const heatmapLabel = `GitHub contribution activity for ${year}: ${totalContributions} contributions${lastSyncedAt ? `, last synced ${formatDate(lastSyncedAt)}` : ""}`;

  return (
    <div className="public-heatmap" role="img" aria-label={heatmapLabel} style={{ gridTemplateColumns: heatmapColumns }}>
      {CONTRIBUTION_WEEKDAY_LABELS.map((label, row) => (
        <span key={`weekday-${label}`} className="public-heatmap-weekday" style={{ gridColumn: 1, gridRow: row + 2 }} aria-hidden="true">{label}</span>
      ))}
      {weeks.map((week, weekIndex) => week.cells.map((cell, rowIndex) => {
        const key = `contribution-${weekIndex}-${rowIndex}`;
        if (!cell) {
          return <span key={key} className="public-heatmap-day" style={{ gridColumn: weekIndex + 2, gridRow: rowIndex + 2, background: CONTRIBUTION_LEVEL_COLORS[0] }} aria-hidden="true" />;
        }
        const available = knownDates.has(cell.date);
        const style = { gridColumn: weekIndex + 2, gridRow: rowIndex + 2, ...(available ? { background: CONTRIBUTION_LEVEL_COLORS[cell.level] ?? CONTRIBUTION_LEVEL_COLORS[0] } : UNAVAILABLE_DAY_STYLE) };
        const tooltip = available ? formatContributionTooltip(cell.date, cell.contributionCount) : `${formatContributionDate(cell.date)}: contribution data unavailable`;
        return <span key={key} className="public-heatmap-day" style={style} title={tooltip} aria-hidden="true" />;
      }))}
      <div className="public-heatmap-months" style={{ gridTemplateColumns: heatmapColumns }} aria-hidden="true">
        {monthLabels.map((label) => (
          <span key={`month-${label.week}-${label.month}`} className="public-heatmap-month" style={{ gridColumn: label.week + 2 }}>{label.month}</span>
        ))}
      </div>
      <div className="public-heatmap-legend" style={{ gridColumn: "1 / -1" }} aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((level) => <i key={`legend-${level}`} style={{ background: CONTRIBUTION_LEVEL_COLORS[level] }} />)}
        <span>More</span>
        <i className="public-heatmap-unavailable" />
        <span>No data</span>
      </div>
      <p className="public-heatmap-summary" style={{ gridColumn: "1 / -1" }} aria-hidden="true">GitHub activity for {year}: {totalContributions} contributions</p>
      {lastSyncedAt && <p className="public-heatmap-summary" style={{ gridColumn: "1 / -1" }} aria-hidden="true">Last synced {formatDate(lastSyncedAt)}</p>}
    </div>
  );
}

type PublicProfileProps = {
  slug: string;
  initialProfile: ApiPublicProfile | null;
  error: string;
};

export default function PublicProfile({ slug, initialProfile, error }: PublicProfileProps) {
  const [profile, setProfile] = useState<ApiPublicProfile | null>(initialProfile);
  const [requestedPage, setRequestedPage] = useState(1);
  const [pageSize, setPageSize] = useState(DESKTOP_PAGE_SIZE);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState("");
  // Remembers the page size the current data was fetched with, so the viewport check only refetches when it changes.
  const pageSizeRef = useRef(DESKTOP_PAGE_SIZE);

  const loadPage = useCallback(async (targetPage: number, targetLimit: number) => {
    setLoadingPage(true);
    setPageError("");
    try {
      const data = await getPublicProfile(slug, { page: targetPage, limit: targetLimit });
      setProfile(data);
    } catch (reason) {
      setPageError(reason instanceof Error ? reason.message : "Unable to load this page.");
    } finally {
      setLoadingPage(false);
    }
  }, [slug]);

  useEffect(() => {
    const media = window.matchMedia(CONTRIBUTION_VIEWPORT_QUERY);
    const update = () => {
      const nextSize = media.matches ? DESKTOP_PAGE_SIZE : MOBILE_PAGE_SIZE;
      if (pageSizeRef.current === nextSize) return;
      pageSizeRef.current = nextSize;
      setPageSize(nextSize);
      setRequestedPage(1);
      void loadPage(1, nextSize);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [loadPage]);

  const goToPage = (targetPage: number) => {
    setRequestedPage(targetPage);
    void loadPage(targetPage, pageSize);
  };

  const pullRequests = useMemo(() => profile?.pullRequests ?? [], [profile]);
  const contributions = useMemo(() => profile?.contributions ?? [], [profile]);

  if (error) return <main className="public-page" id="main-content"><div className="public-message" role="alert"><GitPullRequest size={28} aria-hidden="true"/><h1>Profile unavailable</h1><p>{error}</p></div></main>;
  if (!profile) return <main className="public-page" id="main-content"><div className="public-message" role="status"><div className="public-loader" /><p>Loading profile...</p></div></main>;

  const displayName = profile.displayName || profile.githubUsername || slug;
  const totalPullRequests = profile.total;
  const pageLimit = profile.limit;
  const totalPages = Math.max(1, Math.ceil(totalPullRequests / pageLimit));
  const currentPage = Math.min(profile.page, totalPages);
  const firstVisible = totalPullRequests === 0 ? 0 : (currentPage - 1) * pageLimit + 1;
  const lastVisible = Math.min(currentPage * pageLimit, totalPullRequests);
  const paginationWindow = getPaginationWindow(currentPage, totalPages);

  return <main className="public-page">
    <a className="skip-link" href="#public-content">Skip to contributions</a>
    <div className="public-grain" />
    <div className="public-layout">
      <aside className="public-sidebar" aria-label="Profile summary">
        <div className="public-avatar-wrap">{profile.avatarUrl ? <img className="public-avatar" src={profile.avatarUrl} alt={`${displayName} GitHub avatar`} width={140} height={140} decoding="async" fetchPriority="high" referrerPolicy="no-referrer" /> : <GitPullRequest size={58} aria-hidden="true" />}</div>
        <h1>{displayName}</h1>
        <p className="public-handle">@{profile.githubUsername}</p>
        <p className="public-bio">{profile.bio || "Open-source contributor"}</p>
        <div className="public-links">
          {profile.location && <span><MapPin size={16} aria-hidden="true" />{profile.location}</span>}
          {profile.website && <a href={profile.website.startsWith("http") ? profile.website : `https://${profile.website}`} target="_blank" rel="noopener noreferrer"><Link2 size={16} aria-hidden="true" />{profile.website.replace(/^https?:\/\//, "")}<span className="sr-only"> (opens in a new tab)</span></a>}
          <a href={`https://github.com/${profile.githubUsername}`} target="_blank" rel="noopener noreferrer"><GitPullRequest size={16} aria-hidden="true" />View GitHub <ExternalLink size={12} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
        </div>
        <footer className="public-footer"><GitPullRequest size={20} aria-hidden="true" />Built with PRfolio</footer>
      </aside>
      <section className="public-main" id="public-content" tabIndex={-1} aria-labelledby="public-contributions-heading">
        <header className="public-heading"><h2 id="public-contributions-heading">Open Source Contributions</h2><p>Selected pull requests from open-source work across organizations.</p></header>
        {totalPullRequests === 0 ? <div className="public-empty">No featured contributions have been published yet.</div> : <>
          <div className="public-pr-grid">
            {pullRequests.map((pr) => {
              const [owner, repo] = pr.repositoryFullName.split("/");
              return <article className="public-pr-card" key={`${pr.repositoryFullName}-${pr.number}`}>
                <div className="public-card-top"><h3>{pr.title}</h3><Status state={pr.state} /></div>
                <div className="public-repo"><GitPullRequest size={15} aria-hidden="true" />{owner} <span>/</span> {repo}</div>
                <div className="public-card-bottom"><span className="public-language"><i style={{ background: languageColors[pr.language ?? ""] ?? "#8b96a3" }} aria-hidden="true" />{pr.language || "Other"}</span><span className="public-separator" /><span>#{pr.number}</span><span className="public-separator" /><span><CalendarDays size={13} aria-hidden="true" /><time dateTime={pr.createdAtGitHub}>{formatDate(pr.createdAtGitHub)}</time></span><a href={pr.htmlUrl} target="_blank" rel="noopener noreferrer">View PR <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></div>
              </article>;
            })}
          </div>
          {totalPages > 1 && (
            <nav className="public-pagination" aria-label="Pull request pages">
              <p className="public-pagination-summary">Showing {firstVisible}–{lastVisible} of {totalPullRequests} pull requests</p>
              <div className="public-pagination-controls">
                <button type="button" className="public-pagination-button" onClick={() => goToPage(currentPage - 1)} disabled={loadingPage || currentPage <= 1}>← Previous</button>
                {paginationWindow.map((entry, index) => entry === "ellipsis" ? <span key={`ellipsis-${index}`} className="public-pagination-ellipsis" aria-hidden="true">…</span> : (
                  <button key={`page-${entry}`} type="button" className={`public-pagination-button public-pagination-page ${entry === currentPage ? "is-active" : ""}`} onClick={() => goToPage(entry)} disabled={loadingPage} aria-current={entry === currentPage ? "page" : undefined} aria-label={`Page ${entry}`}>{entry}</button>
                ))}
                <button type="button" className="public-pagination-button" onClick={() => goToPage(currentPage + 1)} disabled={loadingPage || currentPage >= totalPages}>Next →</button>
              </div>
            </nav>
          )}
          {loadingPage && <p className="public-pagination-summary" role="status" aria-live="polite">Loading page…</p>}
          {pageError && <p className="public-pagination-summary" role="alert">{pageError} <button type="button" className="public-pagination-button" onClick={() => goToPage(requestedPage)}>Retry</button></p>}
        </>}
        {profile.contributionGraphVisible && <section className="public-activity" aria-labelledby="public-activity-heading"><div className="public-activity-heading"><h2 id="public-activity-heading">GitHub Contributions</h2><span><i aria-hidden="true" />Shown on profile</span></div><ContributionHeatmap contributions={contributions} lastSyncedAt={profile.lastSyncedAt} /></section>}
      </section>
    </div>
  </main>;
}
