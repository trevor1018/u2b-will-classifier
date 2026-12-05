import { Component, Fragment, useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Hourglass, RotateCw } from "lucide-react";
import {
  formatFollowupDate,
  loadFollowup,
  retryFollowup,
  type Followup,
  type FollowupEvent,
  type FollowupResult,
} from "../lib/followups";

type State = { kind: "loading" } | FollowupResult;

/** Loads one case's follow-up file; `null` id = known not researched. */
function useFollowup(id: string | null): [State, () => void] {
  const [state, setState] = useState<State>(id ? { kind: "loading" } : { kind: "missing" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) {
      setState({ kind: "missing" });
      return;
    }
    let live = true;
    setState({ kind: "loading" });
    (attempt === 0 ? loadFollowup(id) : retryFollowup(id)).then((r) => {
      if (live) setState(r);
    });
    return () => {
      live = false;
    };
  }, [id, attempt]);

  return [state, () => setAttempt((n) => n + 1)];
}

/** 後續追蹤 section of the case drawer. `followupId` is the file to load
 *  (null when the index says the case has not been researched yet);
 *  `publishedAt` is the video's publish date, used to mark where the video
 *  falls on the timeline. */
export function FollowupTimeline({
  followupId,
  publishedAt,
}: {
  followupId: string | null;
  publishedAt: string;
}) {
  return (
    <section id="case-followup" aria-labelledby="case-followup-title">
      <SectionBoundary>
        <FollowupBody followupId={followupId} publishedAt={publishedAt} />
      </SectionBoundary>
    </section>
  );
}

function FollowupBody({ followupId, publishedAt }: { followupId: string | null; publishedAt: string }) {
  const [state, retry] = useFollowup(followupId);
  const asOf = state.kind === "ready" ? (state.data.statusAsOf ?? state.data.researchedAt) : undefined;

  return (
    <>
      <SectionHeading asOf={asOf} />
      {state.kind === "loading" && <Skeleton />}
      {state.kind === "missing" && (
        <Quiet icon={<Hourglass className="h-3.5 w-3.5" />}>
          後續追蹤整理中 — 這個案件的後續發展與出處仍在查證。
        </Quiet>
      )}
      {state.kind === "error" && (
        <Quiet>
          後續追蹤暫時無法載入。
          <button
            type="button"
            onClick={retry}
            className="ml-2 inline-flex items-center gap-1 rounded border border-ink-600 px-2 py-0.5 text-gray-300 hover:border-accent-neon hover:text-accent-neon"
          >
            <RotateCw className="h-3 w-3" /> 重試
          </button>
        </Quiet>
      )}
      {state.kind === "ready" && <Timeline data={state.data} publishedAt={publishedAt} />}
    </>
  );
}

function SectionHeading({ asOf }: { asOf?: string }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h3 id="case-followup-title" className="flex items-baseline gap-2">
        <span className="evidence-tag">FOLLOW-UP</span>
        <span className="text-sm font-bold text-gray-100">後續追蹤</span>
      </h3>
      {asOf && <span className="text-[11px] text-gray-500">資料更新於 {asOf}</span>}
    </div>
  );
}

function Timeline({ data, publishedAt }: { data: Followup; publishedAt: string }) {
  const nAfter = data.events.filter((e) => e.afterVideo).length;
  // The 「影片發布」 divider goes right before the first post-video event.
  const firstAfter = data.events.findIndex((e) => e.afterVideo);
  const videoDate = formatVideoDate(publishedAt);

  return (
    <div className="space-y-3">
      {data.currentStatus && (
        <div className="rounded-md border border-accent-neon/40 bg-accent-neon/[0.06] px-3 py-2.5">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold tracking-wide text-accent-neon">目前狀態</span>
            {nAfter > 0 && (
              <span className="rounded bg-sky-400/15 px-1.5 py-px text-[10px] font-medium text-sky-300">
                影片發布後 {nAfter} 則新進展
              </span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-gray-100">{data.currentStatus}</p>
        </div>
      )}

      {data.noFollowupFound && (
        <Quiet>影片發布後尚無可靠的後續報導{data.events.length > 0 ? "；以下為案件關鍵節點。" : "。"}</Quiet>
      )}

      {data.events.length > 0 && (
        <ol className="relative ml-1.5 border-l border-ink-600">
          {data.events.map((e, i) => (
            <Fragment key={`${e.date}-${i}`}>
              {i === firstAfter && videoDate && <VideoMarker date={videoDate} />}
              <EventItem event={e} />
            </Fragment>
          ))}
          {firstAfter === -1 && videoDate && <VideoMarker date={videoDate} />}
        </ol>
      )}

      {data.events.length > 0 && (
        <p className="text-[10px] leading-relaxed text-gray-600">
          整理自新聞媒體與官方公開資料，每則事件皆附出處；點擊出處開啟原文。
        </p>
      )}
    </div>
  );
}

function VideoMarker({ date }: { date: string }) {
  return (
    <li className="relative py-1.5 pl-4">
      <span
        aria-hidden
        className="absolute -left-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 bg-accent-danger"
      />
      <span className="text-[11px] font-medium text-accent-danger">▶ X調查 影片發布 · {date}</span>
    </li>
  );
}

function EventItem({ event: e }: { event: FollowupEvent }) {
  return (
    <li className="relative pb-3 pl-4 last:pb-0">
      <span
        aria-hidden
        className={
          "absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-ink-900 " +
          (e.afterVideo ? "bg-sky-400" : "bg-ink-600")
        }
      />
      <div
        className={
          e.afterVideo ? "-mx-1 rounded-md border border-sky-400/30 bg-sky-400/[0.06] px-2 py-1.5" : ""
        }
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <time dateTime={e.date} className="text-[11px] tabular-nums text-gray-400">
            {formatFollowupDate(e.date, e.datePrecision)}
          </time>
          {e.afterVideo && (
            <span className="rounded bg-sky-400/20 px-1.5 py-px text-[10px] font-bold text-sky-300">
              影片後
            </span>
          )}
        </div>
        <div className="mt-0.5 text-sm font-medium leading-snug text-gray-100">{e.title}</div>
        {e.detail && <p className="mt-1 text-xs leading-relaxed text-gray-400">{e.detail}</p>}
        {e.sources.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {e.sources.map((s, j) => (
              <li key={j} className="min-w-0">
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={s.title}
                  className="group flex min-w-0 items-baseline gap-1 text-[11px]"
                >
                  <ExternalLink className="h-3 w-3 shrink-0 translate-y-0.5 text-gray-500 group-hover:text-accent-neon" />
                  <span className="shrink-0 font-medium text-accent-neon/90 group-hover:underline">
                    {s.publisher}
                  </span>
                  <span className="min-w-0 truncate text-gray-500">{s.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function Quiet({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-dashed border-ink-700 px-3 py-2 text-xs text-gray-500">
      {icon}
      <span>{children}</span>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="載入後續追蹤中">
      <div className="h-14 animate-pulse rounded-md bg-ink-800" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-ink-800" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-ink-800" />
    </div>
  );
}

function formatVideoDate(publishedAt: string): string | null {
  const d = new Date(publishedAt);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** A bad file must never take the drawer (or the page) down with it. */
class SectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    console.error("[FollowupTimeline]", error);
  }

  render(): ReactNode {
    if (this.state.failed) {
      return <Quiet>後續追蹤暫時無法顯示。</Quiet>;
    }
    return this.props.children;
  }
}
