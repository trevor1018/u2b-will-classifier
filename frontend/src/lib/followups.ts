// Per-case 後續追蹤 (follow-up) timelines.
//
// One researched file per case lives at public/data/followups/<videoId>.json
// (kept out of cases.json, which the weekly refresh job rewrites). A missing
// file means "not researched yet". index.json in the same folder is a small
// derived summary built by scripts/build_followup_index.mjs on every
// `npm run dev` / `npm run build`.

export type DatePrecision = "day" | "month" | "year";

export interface FollowupSource {
  title: string;
  publisher: string;
  url: string;
  publishedAt?: string;
  lang?: string;
}

export interface FollowupEvent {
  /** YYYY-MM-DD, YYYY-MM or YYYY */
  date: string;
  datePrecision: DatePrecision;
  title: string;
  detail: string;
  /** Happened after the video was published — highlighted in the UI. */
  afterVideo: boolean;
  sources: FollowupSource[];
}

export interface Followup {
  id: string;
  caseName?: string;
  researchedAt?: string;
  statusAsOf?: string;
  currentStatus: string;
  events: FollowupEvent[];
  noFollowupFound: boolean;
  // `notes` exists in the files but is internal research commentary; it is
  // deliberately not part of this type so the UI can never render it, and
  // the build strips it from the deployed copies (see vite.config.ts).
}

/** Per-case summary from index.json. */
export interface FollowupSummary {
  /** Number of events after the video's publish date. */
  afterVideo: number;
  /** Date of the most recent post-video event. */
  latestAfterVideo?: string;
  noFollowupFound: boolean;
  statusAsOf?: string;
}

export type FollowupIndex = Record<string, FollowupSummary>;

const base = () => `${import.meta.env.BASE_URL}data/followups/`;

/** Load index.json. Resolves to null (never rejects) when it is unavailable,
 *  so the map still works; the drawer then simply fetches per case. */
export async function loadFollowupIndex(): Promise<FollowupIndex | null> {
  try {
    const res = await fetch(`${base()}index.json`, {
      cache: "no-cache",
      headers: { Accept: "application/json" },
    });
    if (!res.ok || !isJson(res)) return null;
    const body = (await res.json()) as { cases?: unknown };
    if (!body || typeof body.cases !== "object" || body.cases === null) return null;
    return body.cases as FollowupIndex;
  } catch {
    return null;
  }
}

export type FollowupResult =
  | { kind: "ready"; data: Followup }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/** Cache of in-flight / finished loads so reopening a case is instant. Errors
 *  are evicted (see `retryFollowup`) so a retry really refetches. */
const cache = new Map<string, Promise<FollowupResult>>();

export function loadFollowup(id: string): Promise<FollowupResult> {
  let p = cache.get(id);
  if (!p) {
    p = fetchFollowup(id);
    cache.set(id, p);
  }
  return p;
}

export function retryFollowup(id: string): Promise<FollowupResult> {
  cache.delete(id);
  return loadFollowup(id);
}

async function fetchFollowup(id: string): Promise<FollowupResult> {
  let res: Response;
  try {
    res = await fetch(`${base()}${encodeURIComponent(id)}.json`, {
      cache: "no-cache",
      headers: { Accept: "application/json" },
    });
  } catch (err) {
    cache.delete(id);
    return { kind: "error", message: err instanceof Error ? err.message : String(err) };
  }
  // GitHub Pages answers 404 for a missing file; the Vite dev server may
  // answer 200 with its HTML fallback instead, so a non-JSON body counts as
  // missing too.
  if (res.status === 404 || (res.ok && !isJson(res))) return { kind: "missing" };
  if (!res.ok) {
    cache.delete(id);
    return { kind: "error", message: `HTTP ${res.status}` };
  }
  try {
    const data = normalise(await res.json(), id);
    if (!data) return { kind: "error", message: "資料格式不符" };
    return { kind: "ready", data };
  } catch (err) {
    cache.delete(id);
    return { kind: "error", message: err instanceof Error ? err.message : String(err) };
  }
}

function isJson(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").includes("json");
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v : undefined;

/** Only http(s) links are rendered; anything else is dropped. */
function safeUrl(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** Defensive parse: tolerate partial / hand-edited files instead of crashing
 *  the drawer. Drops malformed events and sources, sorts events by date. */
function normalise(raw: unknown, id: string): Followup | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.id !== undefined && r.id !== id) return null;

  const events: FollowupEvent[] = [];
  for (const e of Array.isArray(r.events) ? r.events : []) {
    if (!e || typeof e !== "object") continue;
    const ev = e as Record<string, unknown>;
    const date = str(ev.date);
    const title = str(ev.title);
    if (!date || !title) continue;
    const sources: FollowupSource[] = [];
    for (const s of Array.isArray(ev.sources) ? ev.sources : []) {
      if (!s || typeof s !== "object") continue;
      const so = s as Record<string, unknown>;
      const url = safeUrl(so.url);
      if (!url) continue;
      sources.push({
        url,
        title: str(so.title) ?? url,
        publisher: str(so.publisher) ?? new URL(url).hostname,
        publishedAt: str(so.publishedAt),
        lang: str(so.lang),
      });
    }
    events.push({
      date,
      datePrecision: precisionOf(ev.datePrecision, date),
      title,
      detail: str(ev.detail) ?? "",
      afterVideo: ev.afterVideo === true,
      sources,
    });
  }
  // ISO-ish prefixes sort correctly as strings ("1991" < "1991-07" < "1991-07-24").
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    id,
    caseName: str(r.caseName),
    researchedAt: str(r.researchedAt),
    statusAsOf: str(r.statusAsOf),
    currentStatus: str(r.currentStatus) ?? "",
    events,
    noFollowupFound: r.noFollowupFound === true,
  };
}

function precisionOf(v: unknown, date: string): DatePrecision {
  if (v === "day" || v === "month" || v === "year") return v;
  return date.length >= 10 ? "day" : date.length >= 7 ? "month" : "year";
}

/** "1991-07-24" → "1991年7月24日", honouring the stated precision. */
export function formatFollowupDate(date: string, precision: DatePrecision): string {
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(date);
  if (!m) return date;
  const [, y, mo, d] = m;
  if (precision === "year" || !mo) return `${y}年`;
  if (precision === "month" || !d) return `${y}年${Number(mo)}月`;
  return `${y}年${Number(mo)}月${Number(d)}日`;
}
