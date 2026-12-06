import { useEffect, useState } from "react";
import { Github, MessageSquareWarning, Search, SlidersHorizontal, X, Youtube } from "lucide-react";
import { issueFormUrl } from "../lib/issueReport";
import { activeFilterCount, useFilteredCases, useStore } from "../lib/store";

const SEARCH_DEBOUNCE_MS = 150;

/** Condensed top bar: brand + result count, search, filter-panel toggle and
 *  outbound links. One row from `md` up (incl. landscape phones); portrait
 *  phones wrap search + filter toggle onto a second row. */
export function Header() {
  const payload = useStore((s) => s.payload);
  const total = useStore((s) => s.cases.length);
  const shown = useFilteredCases().length;
  const searchText = useStore((s) => s.searchText);
  const setSearchText = useStore((s) => s.setSearchText);
  const panelOpen = useStore((s) => s.filterPanelOpen);
  const setPanelOpen = useStore((s) => s.setFilterPanelOpen);
  const nActive = useStore(activeFilterCount);
  const reportUrl = issueFormUrl();

  // The box updates on every keystroke; the filter (and the map redraw it
  // triggers) only runs once typing pauses, which keeps typing responsive on
  // slow phones.
  const [draft, setDraft] = useState(searchText);
  useEffect(() => setDraft(searchText), [searchText]);
  useEffect(() => {
    if (draft === searchText) return;
    const t = window.setTimeout(() => setSearchText(draft), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [draft, searchText, setSearchText]);

  return (
    <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-700/60 bg-ink-950/95 px-3 py-2 backdrop-blur">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-neon/10 ring-1 ring-accent-neon/30">
          <Search className="h-4 w-4 text-accent-neon" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold leading-tight tracking-wide">
            X調查 <span className="text-accent-neon">案件分類器</span>
          </h1>
          <p className="evidence-tag truncate" aria-live="polite">
            {payload ? (
              <>
                // {shown === total ? total : `${shown} / ${total}`} 件
                {payload.source === "mock" ? " · MOCK DATA" : ""}
              </>
            ) : (
              "// LOADING…"
            )}
          </p>
        </div>
      </div>

      <div className="order-3 flex w-full items-center gap-2 md:order-2 md:w-auto md:flex-1 lg:max-w-xl">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setSearchText(draft);
            }}
            placeholder="搜尋標題、案件名、國家、城市、類型…"
            aria-label="搜尋案件"
            className="w-full rounded-md border border-ink-700 bg-ink-900 py-1.5 pl-8 pr-8 text-sm placeholder:text-gray-500 focus:border-accent-neon focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {draft && (
            <button
              onClick={() => {
                setDraft("");
                setSearchText("");
              }}
              aria-label="清除搜尋"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-500 hover:text-gray-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          onClick={() => setPanelOpen(!panelOpen)}
          aria-expanded={panelOpen}
          aria-controls="filter-panel"
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition ${
            panelOpen || nActive > 0
              ? "border-accent-neon/60 text-accent-neon"
              : "border-ink-700 text-gray-300 hover:border-accent-neon hover:text-accent-neon"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>篩選</span>
          {nActive > 0 && (
            <span className="rounded bg-accent-neon px-1 font-mono text-[10px] font-bold text-ink-950">
              {nActive}
            </span>
          )}
        </button>
      </div>

      <div className="order-2 ml-auto flex items-center gap-2 text-xs md:order-3">
        <a
          href="https://www.youtube.com/@xdiaocha"
          target="_blank"
          rel="noreferrer"
          title="X調查 原頻道"
          className="flex items-center gap-1.5 rounded-md border border-ink-700 p-1.5 text-gray-300 transition hover:border-accent-danger hover:text-accent-danger sm:px-3"
        >
          <Youtube className="h-4 w-4" />
          <span className="hidden sm:inline">原頻道</span>
        </a>
        <a
          href={import.meta.env.VITE_REPO_URL || "https://github.com/trevor1018/u2b-will-classifier"}
          target="_blank"
          rel="noreferrer"
          title="原始碼"
          className="flex items-center gap-1.5 rounded-md border border-ink-700 p-1.5 text-gray-300 transition hover:border-accent-neon hover:text-accent-neon sm:px-3"
        >
          <Github className="h-4 w-4" />
          <span className="hidden sm:inline">原始碼</span>
        </a>
        {reportUrl && (
          <a
            href={reportUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="問題回報（Google 表單，另開新分頁）"
            aria-label="問題回報（Google 表單，另開新分頁）"
            className="flex items-center gap-1.5 rounded-md border border-ink-700 p-1.5 text-gray-300 transition hover:border-accent-neon hover:text-accent-neon focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-neon sm:px-3"
          >
            <MessageSquareWarning className="h-4 w-4" />
            <span className="hidden sm:inline">問題回報</span>
          </a>
        )}
      </div>
    </header>
  );
}
