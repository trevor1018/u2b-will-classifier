import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Sparkles, SlidersHorizontal, X } from "lucide-react";
import {
  activeFilterCount,
  applyFilters,
  caseCountries,
  DESKTOP_QUERY,
  useFilteredCases,
  useStore,
} from "../lib/store";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { CaseRecord, CaseStatus, CaseType } from "../lib/types";
import {
  CASE_TYPE_COLOR,
  CASE_TYPE_LABEL,
  STATUS_COLOR,
  STATUS_LABEL,
} from "../lib/types";

/** Filter controls. Desktop (≥ lg): a collapsible sidebar beside the map.
 *  Mobile: a bottom sheet over the map. Either way only the panel body
 *  scrolls — the page itself never does. */
export function FilterPanel() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const open = useStore((s) => s.filterPanelOpen);
  const setOpen = useStore((s) => s.setFilterPanelOpen);

  // Crossing the breakpoint resets the panel to that layout's default:
  // sidebar shown on desktop, sheet hidden on mobile.
  useEffect(() => {
    setOpen(isDesktop);
  }, [isDesktop, setOpen]);

  // Esc closes the mobile sheet.
  useEffect(() => {
    if (isDesktop || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDesktop, open, setOpen]);

  if (!open) return null;

  if (isDesktop) {
    return (
      <aside
        id="filter-panel"
        aria-label="篩選條件"
        className="flex w-80 shrink-0 flex-col border-r border-ink-700/60 bg-ink-900"
      >
        <FilterContent />
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="篩選條件">
      <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
      <div
        id="filter-panel"
        className="absolute inset-x-0 bottom-0 flex max-h-[75dvh] flex-col rounded-t-xl border-t border-ink-700 bg-ink-900 shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-ink-700/60 px-4 py-2">
          <span className="flex items-center gap-2 text-sm font-bold">
            <SlidersHorizontal className="h-4 w-4 text-accent-neon" /> 篩選條件
          </span>
          <button
            onClick={() => setOpen(false)}
            aria-label="關閉篩選"
            className="rounded-md p-1 text-gray-400 hover:bg-ink-700 hover:text-gray-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <FilterContent />
        <ShowResultsFooter onClose={() => setOpen(false)} />
      </div>
    </div>
  );
}

/** Mobile-only footer pinned under the scrolling sheet body: shows the live
 *  result count and closes the sheet so the user sees the filtered map. */
function ShowResultsFooter({ onClose }: { onClose: () => void }) {
  const shown = useFilteredCases().length;
  return (
    <div className="shrink-0 border-t border-ink-700/60 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button
        onClick={onClose}
        className="w-full rounded-md bg-accent-neon py-2.5 text-sm font-bold text-ink-950 hover:brightness-110"
      >
        顯示 {shown} 件
      </button>
    </div>
  );
}

/** How many country chips to show before the "更多" expander. */
const COUNTRY_PREVIEW = 12;

/** Count how many cases fall in each bucket. */
function countBy<K>(cases: CaseRecord[], keys: (c: CaseRecord) => Iterable<K>): Map<K, number> {
  const m = new Map<K, number>();
  for (const c of cases) for (const k of keys(c)) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

function FilterContent() {
  const cases = useStore((s) => s.cases);
  const caseTypes = useStore((s) => s.caseTypes);
  const statuses = useStore((s) => s.statuses);
  const country = useStore((s) => s.country);
  const yearRange = useStore((s) => s.yearRange);
  const includeUndated = useStore((s) => s.includeUndated);
  const setIncludeUndated = useStore((s) => s.setIncludeUndated);
  const searchText = useStore((s) => s.searchText);
  const onlyFollowups = useStore((s) => s.onlyFollowups);
  const followupCaseIds = useStore((s) => s.followupCaseIds);
  const toggleOnlyFollowups = useStore((s) => s.toggleOnlyFollowups);
  const toggleCaseType = useStore((s) => s.toggleCaseType);
  const toggleStatus = useStore((s) => s.toggleStatus);
  const toggleCountry = useStore((s) => s.toggleCountry);
  const setYearRange = useStore((s) => s.setYearRange);
  const clearFilters = useStore((s) => s.clearFilters);
  const [showAllCountries, setShowAllCountries] = useState(false);

  // Chip order and year bounds come from the full dataset so they stay put
  // while the user filters.
  const stats = useMemo(() => {
    const typeTotals = countBy(cases, (c) => [c.caseType]);
    const statusTotals = countBy(cases, (c) => [c.status]);
    const countryTotals = countBy(cases, caseCountries);
    const byCount = <K,>(m: Map<K, number>) =>
      Array.from(m.keys()).sort((a, b) => (m.get(b) ?? 0) - (m.get(a) ?? 0));
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of cases) {
      if (c.crimeYear) {
        minY = Math.min(minY, c.crimeYear);
        maxY = Math.max(maxY, c.crimeYear);
      }
    }
    return {
      types: byCount(typeTotals),
      statuses: byCount(statusTotals),
      countries: byCount(countryTotals),
      minYear: isFinite(minY) ? minY : 1900,
      maxYear: isFinite(maxY) ? maxY : new Date().getFullYear(),
    };
  }, [cases]);

  // Faceted counts: for each chip, how many cases would match given every
  // *other* active filter. Keeps the cross-filter readable at a glance.
  const facets = useMemo(() => {
    const inputs = {
      cases,
      caseTypes,
      statuses,
      country,
      yearRange,
      includeUndated,
      searchText,
      onlyFollowups,
      followupCaseIds,
    };
    return {
      followups: applyFilters(inputs, "followup").filter((c) => followupCaseIds.has(c.id)).length,
      types: countBy(applyFilters(inputs, "caseType"), (c) => [c.caseType]),
      statuses: countBy(applyFilters(inputs, "status"), (c) => [c.status]),
      countries: countBy(applyFilters(inputs, "country"), caseCountries),
      undated: applyFilters(inputs, "year").filter((c) => c.crimeYear == null).length,
      active: activeFilterCount(inputs) > 0 || searchText.trim() !== "",
    };
  }, [
    cases,
    caseTypes,
    statuses,
    country,
    yearRange,
    includeUndated,
    searchText,
    onlyFollowups,
    followupCaseIds,
  ]);

  // Countries are already sorted by total count; show the busiest few and
  // tuck the long tail (不明, 海上, 南極 …) behind an expander. A selected
  // country from the tail stays visible while collapsed.
  const topCountries = stats.countries.slice(0, COUNTRY_PREVIEW);
  const hiddenCountryCount = stats.countries.length - topCountries.length;
  const visibleCountries = showAllCountries
    ? stats.countries
    : country !== null && stats.countries.includes(country) && !topCountries.includes(country)
      ? [...topCountries, country]
      : topCountries;

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3">
      {/* Hidden until some case actually has researched developments. */}
      {followupCaseIds.size > 0 && (
        <Section label="FOLLOW-UP" title="後續追蹤">
          <Chip
            label="有後續進展"
            icon={<Sparkles className="h-3 w-3 shrink-0" />}
            wide
            count={facets.followups}
            active={onlyFollowups}
            onClick={toggleOnlyFollowups}
          />
        </Section>
      )}

      <Section label="TYPE" title="案件類型">
        {stats.types.map((t: CaseType) => (
          <Chip
            key={t}
            label={CASE_TYPE_LABEL[t]}
            color={CASE_TYPE_COLOR[t]}
            count={facets.types.get(t) ?? 0}
            active={caseTypes.has(t)}
            onClick={() => toggleCaseType(t)}
          />
        ))}
      </Section>

      <Section label="STATUS" title="破案狀態">
        {stats.statuses.map((s: CaseStatus) => (
          <Chip
            key={s}
            label={STATUS_LABEL[s]}
            color={STATUS_COLOR[s]}
            count={facets.statuses.get(s) ?? 0}
            active={statuses.has(s)}
            onClick={() => toggleStatus(s)}
          />
        ))}
      </Section>

      <Section label="YEAR" title="案發年份" layout="row">
        <YearRangeInputs
          range={yearRange}
          minYear={stats.minYear}
          maxYear={stats.maxYear}
          onChange={setYearRange}
        />
        {yearRange && (
          <label className="flex w-full cursor-pointer items-center gap-1.5 text-xs text-gray-400">
            <input
              type="checkbox"
              checked={includeUndated}
              onChange={(e) => setIncludeUndated(e.target.checked)}
              className="accent-accent-neon"
            />
            含年份不詳
            <span className="font-mono text-[10px] opacity-70">({facets.undated})</span>
          </label>
        )}
      </Section>

      {/* Single select; click again to clear. Selecting also flies the map
          to that country. */}
      <Section label="COUNTRY" title="國家／地區">
        {visibleCountries.map((c) => (
          <Chip
            key={c}
            label={c}
            count={facets.countries.get(c) ?? 0}
            active={country === c}
            onClick={() => toggleCountry(c)}
          />
        ))}
        {hiddenCountryCount > 0 && (
          <button
            onClick={() => setShowAllCountries((v) => !v)}
            aria-expanded={showAllCountries}
            className="flex items-center justify-center gap-0.5 rounded-md px-1.5 py-1 text-xs text-accent-neon hover:bg-ink-700"
          >
            {showAllCountries ? (
              <>
                收合 <ChevronUp className="h-3 w-3" />
              </>
            ) : (
              <>
                更多 ({hiddenCountryCount}) <ChevronDown className="h-3 w-3" />
              </>
            )}
          </button>
        )}
      </Section>

      {facets.active && (
        <button
          onClick={clearFilters}
          className="flex w-full items-center justify-center gap-1 rounded-md border border-ink-700 py-1.5 text-xs text-gray-400 hover:border-accent-danger hover:text-accent-danger"
        >
          <X className="h-3 w-3" /> 清除全部篩選
        </button>
      )}

      <p className="border-t border-ink-700/60 pt-3 text-[11px] leading-relaxed text-gray-500">
        非官方粉絲專案 · 致敬{" "}
        <a
          href="https://www.youtube.com/@xdiaocha"
          target="_blank"
          rel="noreferrer"
          className="text-accent-neon hover:underline"
        >
          X調查 (Will)
        </a>
        。所有案件資料為頻道介紹過之公開內容；本站僅彙整 metadata + 縮圖 + 連回原影片，未重製內容、非營利。
      </p>
    </div>
  );
}

/** Parse a year box. Returns null for empty or non-numeric input. */
function parseYear(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  return Number(t);
}

/** Normalise a [low, high] pair: clamp to the data's bounds and swap the
 *  ends if they arrive inverted. */
function normaliseRange(low: number, high: number, min: number, max: number): [number, number] {
  const clamp = (y: number) => Math.min(max, Math.max(min, y));
  const a = clamp(low);
  const b = clamp(high);
  return a <= b ? [a, b] : [b, a];
}

/** Two year boxes backed by local drafts, so the user can type freely
 *  (empty, half-typed "19", out-of-range) without the filter jumping. A draft
 *  is applied as soon as it forms a valid in-range, non-inverted pair; on
 *  blur/Enter it is clamped and swapped into shape, or reverted to the last
 *  valid value when empty. */
function YearRangeInputs({
  range,
  minYear,
  maxYear,
  onChange,
}: {
  range: [number, number] | null;
  minYear: number;
  maxYear: number;
  onChange: (r: [number, number]) => void;
}) {
  const [low, high] = range ?? [minYear, maxYear];
  const [draft, setDraft] = useState<[string, string]>([String(low), String(high)]);

  // Re-sync when the committed range changes from outside (clear filters,
  // normalisation on blur, new data bounds).
  useEffect(() => {
    setDraft([String(low), String(high)]);
  }, [low, high]);

  const edit = (i: 0 | 1, text: string) => {
    const next: [string, string] = i === 0 ? [text, draft[1]] : [draft[0], text];
    setDraft(next);
    const y = parseYear(text);
    if (y === null || y < minYear || y > maxYear) return;
    const pair: [number, number] = i === 0 ? [y, high] : [low, y];
    if (pair[0] <= pair[1]) onChange(pair);
  };

  const commit = () => {
    const a = parseYear(draft[0]) ?? low;
    const b = parseYear(draft[1]) ?? high;
    const pair = normaliseRange(a, b, minYear, maxYear);
    if (pair[0] !== low || pair[1] !== high || range === null) {
      // Leaving both boxes at the full span is not a filter.
      if (range === null && pair[0] === minYear && pair[1] === maxYear) {
        setDraft([String(low), String(high)]);
        return;
      }
      onChange(pair);
    }
    setDraft([String(pair[0]), String(pair[1])]);
  };

  const box = (i: 0 | 1, label: string) => (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      value={draft[i]}
      min={minYear}
      max={maxYear}
      onChange={(e) => edit(i, e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
      className="w-20 rounded border border-ink-700 bg-ink-950 px-2 py-1 text-center text-xs"
    />
  );

  return (
    <>
      {box(0, "起始年份")}
      <span className="text-xs text-gray-500">—</span>
      {box(1, "結束年份")}
    </>
  );
}

/** Option chips sit in equal-width columns (the same track width in every
 *  section, so columns line up down the whole panel: 3 across in the
 *  desktop sidebar and on a phone, more on wider sheets). "row" is for
 *  free-form controls such as the year boxes. */
function Section({
  label,
  title,
  layout = "grid",
  children,
}: {
  label: string;
  title: string;
  layout?: "grid" | "row";
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-1.5 flex items-baseline gap-2">
        <span className="evidence-tag">{label}</span>
        <span className="text-xs text-gray-400">{title}</span>
      </h3>
      <div
        className={
          layout === "grid"
            ? "grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5"
            : "flex flex-wrap items-center gap-1.5"
        }
      >
        {children}
      </div>
    </section>
  );
}

function Chip({
  label,
  icon,
  color,
  count,
  active,
  wide,
  onClick,
}: {
  label: string;
  icon?: React.ReactNode;
  /** Span two grid columns, for a longer label that would otherwise truncate. */
  wide?: boolean;
  /** Category colour; omitted for neutral (country) chips. */
  color?: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  const style = color
    ? active
      ? { backgroundColor: color, borderColor: color, color: "#0b1018" }
      : { borderColor: color + "55", color }
    : undefined;
  const neutral = active
    ? "border-accent-neon bg-accent-neon/15 text-accent-neon"
    : "border-ink-700 text-gray-400 hover:border-gray-500 hover:text-gray-200";
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title={label}
      style={style}
      className={`flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-1 text-xs font-medium transition hover:brightness-125 ${wide ? "col-span-2" : ""} ${
        color ? "" : neutral
      } ${count === 0 && !active ? "opacity-60" : ""}`}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <span className="shrink-0 font-mono text-[10px] opacity-70">{count}</span>
    </button>
  );
}
