import { useEffect } from "react";
import { Search } from "lucide-react";
import { useStore } from "./lib/store";
import { loadCases } from "./lib/dataLoader";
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
    loadCases()
      .then(setData)
      .catch((err) => setError(err.message ?? String(err)));
  }, [setData, setLoading, setError]);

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

export default App;
