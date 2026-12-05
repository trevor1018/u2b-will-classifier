import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { fold } from "./fold";
import type { CaseRecord, CaseStatus, CaseType, CasesPayload } from "./types";
import type { FollowupIndex } from "./followups";
import { CASE_TYPE_LABEL, STATUS_LABEL } from "./types";

interface FilterState {
  /** All cases loaded from /data/cases.json */
  cases: CaseRecord[];
  payload: CasesPayload | null;
  /** Summary of researched 後續追蹤 files (null = index unavailable). */
  followupIndex: FollowupIndex | null;
  /** Cases with researched developments after the video. Multi-part cases
   *  count as a whole: if any episode has some, every episode is in here. */
  followupCaseIds: Set<string>;
  loading: boolean;
  error: string | null;

  /** Active filters (empty set = all) */
  caseTypes: Set<CaseType>;
  statuses: Set<CaseStatus>;
  /** Single-select country (null = all). When set, the map zooms to it. */
  country: string | null;
  yearRange: [number, number] | null; // by crimeYear; null = all
  /** With a year range active, also keep cases whose crimeYear is unknown. */
  includeUndated: boolean;
  searchText: string;
  /** Only show cases with developments after the video (「有後續進展」). */
  onlyFollowups: boolean;
  /** Currently focused case (clicked on the map). null = none. */
  focusedCaseId: string | null;
  /** Filter panel visibility. Desktop renders it as a sidebar (open by
   *  default); mobile renders it as a bottom sheet (closed by default). */
  filterPanelOpen: boolean;

  /** Actions */
  setData: (payload: CasesPayload, followupIndex?: FollowupIndex | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  toggleCaseType: (t: CaseType) => void;
  toggleStatus: (s: CaseStatus) => void;
  toggleCountry: (c: string) => void;
  setYearRange: (r: [number, number] | null) => void;
  setIncludeUndated: (on: boolean) => void;
  setSearchText: (q: string) => void;
  toggleOnlyFollowups: () => void;
  focusCase: (id: string | null) => void;
  setFilterPanelOpen: (open: boolean) => void;
  clearFilters: () => void;
}

/** Viewport width at which the filter panel becomes a sidebar (Tailwind `lg`). */
export const DESKTOP_QUERY = "(min-width: 1024px)";

function isDesktopViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia(DESKTOP_QUERY).matches;
}

export const useStore = create<FilterState>((set) => ({
  cases: [],
  payload: null,
  followupIndex: null,
  followupCaseIds: new Set(),
  loading: true,
  error: null,
  caseTypes: new Set(),
  statuses: new Set(),
  country: null,
  yearRange: null,
  includeUndated: false,
  searchText: "",
  onlyFollowups: false,
  focusedCaseId: null,
  filterPanelOpen: isDesktopViewport(),

  setData: (payload, followupIndex = null) => {
    // Fold every case's search text up front so the first keystroke is cheap.
    for (const c of payload.cases) searchHaystack(c);
    set({
      payload,
      cases: payload.cases,
      followupIndex,
      followupCaseIds: casesWithFollowups(payload.cases, followupIndex),
      loading: false,
      error: null,
    });
  },
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error, loading: false }),

  toggleCaseType: (t) =>
    set((s) => {
      const next = new Set(s.caseTypes);
      next.has(t) ? next.delete(t) : next.add(t);
      return { caseTypes: next };
    }),
  toggleStatus: (st) =>
    set((s) => {
      const next = new Set(s.statuses);
      next.has(st) ? next.delete(st) : next.add(st);
      return { statuses: next };
    }),
  toggleCountry: (c) =>
    set((s) => ({ country: s.country === c ? null : c })),
  setYearRange: (r) => set({ yearRange: r }),
  setIncludeUndated: (on) => set({ includeUndated: on }),
  setSearchText: (q) => set({ searchText: q }),
  toggleOnlyFollowups: () => set((s) => ({ onlyFollowups: !s.onlyFollowups })),
  focusCase: (id) => set({ focusedCaseId: id }),
  setFilterPanelOpen: (open) => set({ filterPanelOpen: open }),
  clearFilters: () =>
    set({
      caseTypes: new Set(),
      statuses: new Set(),
      country: null,
      yearRange: null,
      includeUndated: false,
      searchText: "",
      onlyFollowups: false,
      focusedCaseId: null,
    }),
}));

/** The slice of state that determines which cases are visible. */
export type FilterInputs = Pick<
  FilterState,
  | "cases"
  | "caseTypes"
  | "statuses"
  | "country"
  | "yearRange"
  | "includeUndated"
  | "searchText"
  | "onlyFollowups"
  | "followupCaseIds"
>;

/** A filter dimension that `applyFilters` can be told to skip. */
export type FacetKey = "caseType" | "status" | "country" | "year" | "followup";

function casesWithFollowups(cases: CaseRecord[], index: FollowupIndex | null): Set<string> {
  const out = new Set<string>();
  if (!index) return out;
  const groups = new Set<string>();
  for (const c of cases) {
    if ((index[c.id]?.afterVideo ?? 0) > 0) {
      out.add(c.id);
      if (c.episodeGroup) groups.add(c.episodeGroup);
    }
  }
  for (const c of cases) if (c.episodeGroup && groups.has(c.episodeGroup)) out.add(c.id);
  return out;
}

/** Folded search text per case, built once on first use. Keyed by the record
 *  object, so a fresh payload gets fresh entries. */
const haystacks = new WeakMap<CaseRecord, string>();

/** Everything free-text search looks at, folded (lowercase, NFKC, and
 *  traditional/simplified variants unified — see fold.ts). */
export function searchHaystack(c: CaseRecord): string {
  let hay = haystacks.get(c);
  if (hay === undefined) {
    const parts = [
      c.title,
      c.caseName,
      c.country ?? "",
      c.city ?? "",
      CASE_TYPE_LABEL[c.caseType] ?? "",
      STATUS_LABEL[c.status] ?? "",
    ];
    for (const p of c.points ?? []) parts.push(p.country ?? "", p.city ?? "");
    hay = fold(parts.join(" "));
    haystacks.set(c, hay);
  }
  return hay;
}

/** Apply all active filters to the case list. Pure (no Zustand deps).
 *  `ignore` skips one dimension, which yields faceted counts: "how many cases
 *  would match if I picked this chip, given every *other* active filter". */
export function applyFilters(state: FilterInputs, ignore?: FacetKey): CaseRecord[] {
  const {
    cases,
    caseTypes,
    statuses,
    country,
    yearRange,
    includeUndated,
    searchText,
    onlyFollowups,
    followupCaseIds,
  } = state;
  const q = fold(searchText.trim());
  return cases.filter((c) => {
    if (ignore !== "caseType" && caseTypes.size > 0 && !caseTypes.has(c.caseType)) return false;
    if (ignore !== "status" && statuses.size > 0 && !statuses.has(c.status)) return false;
    if (ignore !== "country" && country) {
      // A case matches the country filter if its primary country matches
      // OR any of its points sits in that country (compilation case).
      const primary = c.country === country;
      const inPoints = c.points?.some((p) => p.country === country) ?? false;
      if (!primary && !inPoints) return false;
    }
    if (ignore !== "followup" && onlyFollowups && !followupCaseIds.has(c.id)) {
      return false;
    }
    if (ignore !== "year" && yearRange) {
      if (c.crimeYear == null) {
        if (!includeUndated) return false;
      } else if (c.crimeYear < yearRange[0] || c.crimeYear > yearRange[1]) {
        return false;
      }
    }
    if (q && !searchHaystack(c).includes(q)) return false;
    return true;
  });
}

/** Hook returning filtered cases. Uses shallow equality so consumers get a
 *  STABLE array reference when filter state hasn't actually changed — without
 *  this, every store update produces a fresh array via filter() and the
 *  components downstream (especially the map) loop infinitely on
 *  "props changed". */
export function useFilteredCases(): CaseRecord[] {
  return useStore(useShallow((s) => applyFilters(s)));
}

/** Countries a case touches: its primary country plus any per-point country
 *  (multi-country compilations show up under every country they visit). */
export function caseCountries(c: CaseRecord): Set<string> {
  const out = new Set<string>();
  if (c.country) out.add(c.country);
  for (const p of c.points ?? []) if (p.country) out.add(p.country);
  return out;
}

/** Number of active filters, excluding free-text search. */
export function activeFilterCount(s: FilterInputs): number {
  return (
    s.caseTypes.size +
    s.statuses.size +
    (s.country !== null ? 1 : 0) +
    (s.yearRange !== null ? 1 : 0) +
    (s.onlyFollowups ? 1 : 0)
  );
}
