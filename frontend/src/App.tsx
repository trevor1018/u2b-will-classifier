import { useEffect } from "react";
import { Search } from "lucide-react";
import { useStore } from "./lib/store";
import { loadCases } from "./lib/dataLoader";
import { loadFollowupIndex } from "./lib/followups";
import { Header } from "./components/Header";
import { FilterPanel } from "./components/FilterPanel";
import { CaseDetailDrawer } from "./components/CaseDetailDrawer";
import { MapView } from "./views/MapView";

/** One-page layout: header on top, map filling everything else, filters as a
 *  sidebar (desktop) or bottom sheet (mobile). The page never scrolls — see
 *  the html/body/#root rules in index.css. */
function App() {
  const setData = useStore((s) => s.setData);
  const setLoading = useStore((s) => s.setLoading);
  const setError = useStore((s) => s.setError);
  const loading = useStore((s) => s.loading);
  const error = useStore((s) => s.error);

  useEffect(() => {
    setLoading(true);
    // The follow-up index is tiny and never rejects; loading it alongside the
    // cases lets the map draw its 「有後續進展」 highlight on first paint.
    Promise.all([loadCases(), loadFollowupIndex()])
      .then(([payload, index]) => setData(payload, index))
      .catch((err) => setError(err.message ?? String(err)));
  }, [setData, setLoading, setError]);

  useCaseDeepLink(!loading && !error);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-ink-950 text-gray-100">
      <Header />
      <main className="relative flex min-h-0 flex-1">
        {error ? (
          <div className="m-4 self-start rounded-md border border-accent-danger/40 bg-accent-danger/10 px-4 py-3 text-sm">
            載入失敗：{error}
          </div>
        ) : loading ? (
          <div className="flex flex-1 items-center justify-center text-gray-400">
            <Search className="mr-2 h-5 w-5 animate-pulse" />
            正在解密檔案…
          </div>
        ) : (
          <>
            <FilterPanel />
            <MapView />
          </>
        )}
      </main>
      <CaseDetailDrawer />
    </div>
  );
}

/** History-state marker for the entry pushed when the drawer opens. */
const DRAWER_ENTRY = "u2bCaseDrawer";

/** The case id named by the URL hash: `#case=<videoId>` (also accepts
 *  `#/case/<videoId>`), or null. */
function caseIdFromHash(hash: string): string | null {
  const path = /^#\/case\/([^/?#]+)/.exec(hash);
  if (path) {
    try {
      return decodeURIComponent(path[1]);
    } catch {
      return null;
    }
  }
  return new URLSearchParams(hash.slice(1)).get("case");
}

function isDrawerEntry(state: unknown): boolean {
  return typeof state === "object" && state !== null && DRAWER_ENTRY in state;
}

/** `#case=<videoId>` opens that case's drawer, and the hash follows the
 *  drawer, so a case can be shared or bookmarked. Opening the drawer pushes
 *  a history entry, so the browser's (or Android's) back button closes the
 *  drawer instead of leaving the site; closing it any other way pops that
 *  entry again so the history does not fill up with drawer visits. */
function useCaseDeepLink(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const { focusCase } = useStore.getState();
    const urlFor = (hash: string) => window.location.pathname + window.location.search + hash;
    const fromHash = () => {
      const id = caseIdFromHash(window.location.hash);
      const { cases, focusedCaseId } = useStore.getState();
      if (id !== focusedCaseId && (id === null || cases.some((c) => c.id === id))) focusCase(id);
    };

    // Landing on a shared link: put a case-less entry underneath the case
    // entry, so back closes the drawer and stays on the map.
    const landing = caseIdFromHash(window.location.hash);
    if (landing && !isDrawerEntry(window.history.state) && useStore.getState().cases.some((c) => c.id === landing)) {
      const hash = `#case=${encodeURIComponent(landing)}`;
      window.history.replaceState(null, "", urlFor(""));
      window.history.pushState({ [DRAWER_ENTRY]: true }, "", urlFor(hash));
    }
    fromHash();
    // Traversing between entries that differ only in the hash fires
    // hashchange; popstate covers the rest.
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("popstate", fromHash);

    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.focusedCaseId === prev.focusedCaseId) return;
      const hash = s.focusedCaseId ? `#case=${encodeURIComponent(s.focusedCaseId)}` : "";
      // Already there: the change came from the URL (back/forward, typed hash).
      if (caseIdFromHash(window.location.hash) === s.focusedCaseId) return;
      if (!prev.focusedCaseId) {
        window.history.pushState({ [DRAWER_ENTRY]: true }, "", urlFor(hash));
      } else if (!s.focusedCaseId && isDrawerEntry(window.history.state)) {
        window.history.back();
      } else {
        window.history.replaceState(window.history.state, "", urlFor(hash));
      }
    });
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("popstate", fromHash);
      unsubscribe();
    };
  }, [ready]);
}

export default App;
