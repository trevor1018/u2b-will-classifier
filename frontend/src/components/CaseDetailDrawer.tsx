import { useEffect, useRef, useState } from "react";
import { ExternalLink, MessageSquareWarning, Play, Sparkles, X } from "lucide-react";
import { useStore } from "../lib/store";
import { cleanDescription } from "../lib/description";
import { caseIssueFormUrl } from "../lib/issueReport";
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
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const c = focusedCaseId ? cases.find((x) => x.id === focusedCaseId) : null;
  const open = c != null;

  // Modal focus: move focus into the drawer when it opens, and give it back
  // to whatever had it (e.g. the map or a search result) when it closes.
  // Switching cases/episodes keeps the drawer open, so this runs once per open.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) {
        previous.focus();
      }
    };
  }, [open]);

  // Esc closes the drawer; Tab/Shift+Tab cycle within it, and focus that
  // lands outside it anyway (e.g. after the focused episode button
  // re-renders away) is pulled back in.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        focus(null);
        return;
      }
      const dialog = dialogRef.current;
      if (e.key !== "Tab" || !dialog) return;
      const items = focusableIn(dialog);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && e.target instanceof Node && !dialog.contains(e.target)) {
        closeRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open, focus]);

  if (!c) return null;

  const description = cleanDescription(c.description);
  const reportUrl = caseIssueFormUrl(c);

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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col border-l border-ink-700 bg-ink-900 shadow-2xl sm:max-w-md"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ink-700/60 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="evidence-tag">
              {/* YouTube IDs are case-sensitive: keep the tag's uppercase off them. */}
              CASE FILE · <span className="normal-case">{c.id}</span>
            </span>
            <h2 id="case-drawer-title" className="mt-1 text-lg font-bold leading-tight">
              {c.caseName}
            </h2>
          </div>
          <button
            ref={closeRef}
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
              <VideoFacade key={c.id} videoId={c.id} title={c.caseName} />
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
            {/* YouTube reports no view/like counts for members-only uploads
                (they come back as 0), so leave them out rather than show 0. */}
            {!c.memberOnly && (
              <>
                <Row label="觀看數" value={c.viewCount.toLocaleString()} />
                <Row label="按讚數" value={c.likeCount.toLocaleString()} />
              </>
            )}
            <Row label="留言數" value={c.commentCount.toLocaleString()} />
            <Row
              label="發布"
              value={new Date(c.publishedAt).toLocaleDateString("zh-Hant")}
            />
          </dl>

          {description && (
            <p className="mt-4 break-words rounded-md border border-ink-700 bg-ink-950 p-3 text-xs leading-relaxed text-gray-400">
              {description}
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

          {reportUrl && (
            <a
              href={reportUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="回報此案件問題（Google 表單，另開新分頁）"
              className="mx-auto mt-3 flex w-fit items-center gap-1.5 rounded px-1 text-xs text-gray-400 underline-offset-2 transition hover:text-accent-neon hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-neon"
            >
              <MessageSquareWarning className="h-3.5 w-3.5" /> 回報此案件問題
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}

/** A click-to-load YouTube player: shows the thumbnail until the user asks
 *  to play, so opening a case loads no YouTube scripts or cookies. The
 *  player itself comes from youtube-nocookie.com. */
function VideoFacade({ videoId, title }: { videoId: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // The play button unmounts on click; hand focus to the player instead of
  // dropping it on <body>.
  useEffect(() => {
    if (playing) iframeRef.current?.focus();
  }, [playing]);

  if (playing) {
    return (
      <iframe
        ref={iframeRef}
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1`}
        className="h-full w-full"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        title={title}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      aria-label={`播放影片：${title}`}
      className="group relative block h-full w-full"
    >
      <img
        src={`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`}
        alt=""
        className="h-full w-full object-cover opacity-80 transition group-hover:opacity-100"
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-12 w-16 items-center justify-center rounded-xl bg-red-600/90 shadow-lg transition group-hover:bg-red-600 group-focus-visible:ring-2 group-focus-visible:ring-white">
          <Play className="h-6 w-6 fill-white text-white" />
        </span>
      </span>
    </button>
  );
}

/** Keyboard-focusable elements inside `root`, in DOM order, skipping
 *  hidden ones. */
function focusableIn(root: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), iframe, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.getClientRects().length > 0,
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
