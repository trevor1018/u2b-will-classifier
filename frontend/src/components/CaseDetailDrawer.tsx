import { useEffect, useRef } from "react";
import { ExternalLink, Sparkles, X } from "lucide-react";
import { useStore } from "../lib/store";
import { FollowupTimeline } from "./FollowupTimeline";
import {
  CASE_TYPE_COLOR,
  CASE_TYPE_LABEL,
  STATUS_COLOR,
  STATUS_LABEL,
} from "../lib/types";

export function CaseDetailDrawer() {
  const focusedCaseId = useStore((s) => s.focusedCaseId);
  const cases = useStore((s) => s.cases);
  const focus = useStore((s) => s.focusCase);
  const followupIndex = useStore((s) => s.followupIndex);
  const followupCaseIds = useStore((s) => s.followupCaseIds);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const followupRef = useRef<HTMLDivElement>(null);

  const c = focusedCaseId ? cases.find((x) => x.id === focusedCaseId) : null;

  // Esc closes the drawer.
  useEffect(() => {
    if (!focusedCaseId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") focus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusedCaseId, focus]);

  if (!c) return null;

  const ytEmbed = `https://www.youtube.com/embed/${c.id}`;

  // Sibling episodes of the same multi-part case (上/下集), ordered 上→下.
  const siblings = c.episodeGroup
    ? cases
        .filter((x) => x.episodeGroup === c.episodeGroup)
        .sort((a, b) => (a.episodeIndex ?? 0) - (b.episodeIndex ?? 0))
    : [];

  // Which follow-up file to show. Episodes of one case share a timeline, so
  // an episode without its own file borrows a sibling's. With an index we
  // know up front when nothing was researched (null → no fetch, no 404);
  // without one we just try this episode's file.
  const followupId = !followupIndex
    ? c.id
    : followupIndex[c.id]
      ? c.id
      : (siblings.find((s) => followupIndex[s.id])?.id ?? null);
  const hasFollowup = followupCaseIds.has(c.id);

  // Scroll the timeline to just below the player (which may be sticky and
  // would otherwise cover the section's heading).
  const scrollToFollowup = () => {
    const scroller = scrollerRef.current;
    const section = followupRef.current;
    if (!scroller || !section) return;
    const player = playerRef.current;
    const stuck = player && getComputedStyle(player).position === "sticky" ? player.offsetHeight : 0;
    const top =
      scroller.scrollTop +
      section.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      stuck;
    scroller.scrollTo({ top, behavior: "smooth" });
  };

  return (
    // The map isolates Leaflet's z-indexes (see MapView), so z-50 is enough
    // to sit above the map, header and filter sheet. Full-screen on phones,
    // right-hand side panel from `sm` up; either way the drawer is exactly
    // viewport-tall and only its body scrolls.
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={() => focus(null)}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col border-l border-ink-700 bg-ink-900 shadow-2xl sm:max-w-md"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ink-700/60 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="evidence-tag">CASE FILE · {c.id}</span>
            <h2 id="case-drawer-title" className="mt-1 text-lg font-bold leading-tight">
              {c.caseName}
            </h2>
          </div>
          <button
            onClick={() => focus(null)}
            aria-label="關閉案件"
            className="shrink-0 rounded-md p-1 text-gray-400 hover:bg-ink-700 hover:text-gray-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Keyed by case so switching cases/episodes starts at the top. */}
        <div
          key={c.id}
          ref={scrollerRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-5"
        >
          {/* No top padding on the scroller itself: the sticky player below
              pins to its very top edge. */}
          <div className="mb-3 flex flex-wrap gap-1.5 pt-4">
            <span
              className="rounded-md px-2 py-0.5 text-xs font-medium"
              style={{ backgroundColor: CASE_TYPE_COLOR[c.caseType] + "33", color: CASE_TYPE_COLOR[c.caseType] }}
            >
              {CASE_TYPE_LABEL[c.caseType]}
            </span>
            <span
              className="rounded-md px-2 py-0.5 text-xs font-medium"
              style={{ backgroundColor: STATUS_COLOR[c.status] + "33", color: STATUS_COLOR[c.status] }}
            >
              {STATUS_LABEL[c.status]}
            </span>
            {c.memberOnly && (
              <span className="rounded-md bg-yellow-500/20 px-2 py-0.5 text-xs font-medium text-yellow-400">
                🔒 會員專屬
              </span>
            )}
            {hasFollowup && (
              <button
                type="button"
                onClick={scrollToFollowup}
                className="flex items-center gap-1 rounded-md bg-sky-400/15 px-2 py-0.5 text-xs font-medium text-sky-300 hover:bg-sky-400/25"
              >
                <Sparkles className="h-3 w-3" /> 有後續進展
              </button>
            )}
          </div>

          {siblings.length > 1 && (
            <div className="mb-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs text-sky-400">
                📑 多集案件 · 共 {siblings.length} 集
              </div>
              <div className="flex flex-wrap gap-1.5">
                {siblings.map((s) => {
                  const active = s.id === c.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => focus(s.id)}
                      className={
                        "rounded-md border px-3 py-1 text-xs font-medium transition " +
                        (active
                          ? "border-accent-neon bg-accent-neon/15 text-accent-neon"
                          : "border-ink-700 text-gray-400 hover:border-ink-600 hover:text-gray-200")
                      }
                    >
                      {active ? "▶ " : ""}
                      {s.episodeLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* On viewports tall enough, the player sticks to the top of the
              scrolling body so it stays watchable while reading the
              follow-up timeline below it. Short (landscape phone) viewports
              let it scroll away, or it would eat the whole drawer. */}
          <div
            ref={playerRef}
            className="z-10 -mx-4 bg-ink-900 px-4 pb-3 sm:-mx-5 sm:px-5 [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-0"
          >
            <div className="aspect-video overflow-hidden rounded-md border border-ink-700 bg-black">
              <iframe
                src={ytEmbed}
                className="h-full w-full"
                allowFullScreen
                title={c.caseName}
              />
            </div>
          </div>

          <div ref={followupRef}>
            <FollowupTimeline key={c.id} followupId={followupId} publishedAt={c.publishedAt} />
          </div>

          <dl className="mt-5 grid grid-cols-2 border-t border-ink-700/60 pt-4 gap-x-4 gap-y-2 text-xs">
            <Row label="案發年份" value={c.crimeYear?.toString() ?? "—"} />
            <Row label="結案年份" value={c.resolveYear?.toString() ?? "—"} />
            <Row label="國家" value={c.country ?? "—"} />
            <Row label="城市" value={c.city ?? "—"} />
            <Row label="觀看數" value={c.viewCount.toLocaleString()} />
            <Row label="按讚數" value={c.likeCount.toLocaleString()} />
            <Row label="留言數" value={c.commentCount.toLocaleString()} />
            <Row
              label="發布"
              value={new Date(c.publishedAt).toLocaleDateString("zh-Hant")}
            />
          </dl>

          {c.description && (
            <p className="mt-4 break-words rounded-md border border-ink-700 bg-ink-950 p-3 text-xs leading-relaxed text-gray-400">
              {c.description}
            </p>
          )}

          <a
            href={c.url}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-md border border-accent-neon bg-accent-neon/10 px-4 py-2 text-sm font-medium text-accent-neon transition hover:bg-accent-neon/20"
          >
            <ExternalLink className="h-4 w-4" /> 在 YouTube 觀看
          </a>
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-200">{value}</dd>
    </>
  );
}
