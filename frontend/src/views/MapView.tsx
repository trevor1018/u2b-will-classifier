import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet.markercluster";
import { Globe2, SearchX } from "lucide-react";
import { useStore, useFilteredCases } from "../lib/store";
import { CASE_TYPE_COLOR, CASE_TYPE_LABEL, STATUS_LABEL } from "../lib/types";
import type { CaseRecord, CasePoint } from "../lib/types";
import { COUNTRY_GEO } from "../lib/countryGeo";
import type { FollowupIndex } from "../lib/followups";

// Expand a case into one or more (lat, lon, label, key) entries that the map
// will draw as separate markers. Multi-incident / compilation cases (e.g. a
// cruise overboard compilation with three different cruise routes) carry an
// optional `points` array; if present we use that, otherwise fall back to the
// case's single primary lat/lon.
interface RenderablePoint {
  caseId: string;
  /** Unique per-marker key — `${caseId}#${pointIndex}` */
  key: string;
  lat: number;
  lon: number;
  /** What to show in the tooltip's location row */
  city: string | undefined;
}

// A non-primary episode (下集, 第二集…) of a multi-part case. Its marker is
// folded into the 上集's marker; the drawer exposes it via the episode tabs.
function isSecondaryEpisode(c: CaseRecord): boolean {
  return c.episodeGroup != null && (c.episodeIndex ?? 0) > 0;
}

function expandPoints(c: CaseRecord): RenderablePoint[] {
  if (c.points && c.points.length > 0) {
    return c.points.map((p, i) => ({
      caseId: c.id,
      key: `${c.id}#${i}`,
      lat: p.lat,
      lon: p.lon,
      city: p.label || p.city || c.city || p.country || c.country,
    }));
  }
  if (c.lat != null && c.lon != null) {
    return [
      {
        caseId: c.id,
        key: c.id,
        lat: c.lat,
        lon: c.lon,
        city: c.city || c.country,
      },
    ];
  }
  return [];
}

// Some cases share an identical lat/lon (country-centroid fallback when the
// LLM didn't extract a city). Stacked points never separate at any zoom, so
// the user only sees the cluster icon and a synthetic "spiderfy" fan that
// looks unrelated to real geography.
//
// Compute deterministic display coords: cases that share a position get
// distributed on a small circle around it (radius scales with √count but is
// capped at ~3km, so a 25-case Hong Kong stack stays in Hong Kong instead of
// spilling into Shenzhen and the sea). The ring only opens up at street-level
// zoom; until then markercluster keeps the stack as one numbered cluster.
// Single-point cases keep their real coords.
function buildDisplayCoords(
  allCases: CaseRecord[],
): Map<string, [number, number]> {
  const groups = new Map<string, RenderablePoint[]>();
  // Walk all renderable points (one case can contribute multiple)
  for (const c of allCases) {
    // Secondary episodes (下集…) collapse into their 上集 marker — skip them
    // here so a multi-part case occupies a single position, not a jittered pair.
    if (isSecondaryEpisode(c)) continue;
    for (const p of expandPoints(c)) {
      // ~1km bucket. Two markers within 1km share a key and get visually
      // separated by jitter; otherwise their exact distinct coords stay.
      const key = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
      let arr = groups.get(key);
      if (!arr) {
        arr = [];
        groups.set(key, arr);
      }
      arr.push(p);
    }
  }
  const out = new Map<string, [number, number]>();
  for (const [key, group] of groups) {
    if (group.length === 1) {
      out.set(group[0].key, [group[0].lat, group[0].lon]);
      continue;
    }
    // Sort by key so positions are stable across filter changes
    group.sort((a, b) => a.key.localeCompare(b.key));
    const [baseLat, baseLon] = key.split(",").map(Number);
    // n=2 → 0.014° (≈1.5km), n≥9 → capped at 0.03° (≈3km). Small enough to
    // stay inside a city, large enough that the ring separates by about
    // zoom 13; markercluster clusters it until then.
    const radius = Math.min(0.03, 0.01 * Math.sqrt(group.length));
    for (let i = 0; i < group.length; i++) {
      const angle = (i * 2 * Math.PI) / group.length;
      out.set(group[i].key, [
        baseLat + radius * Math.sin(angle),
        // Compensate longitude for latitude (1°lon shrinks at high lat)
        baseLon + (radius * Math.cos(angle)) / Math.max(0.2, Math.cos((baseLat * Math.PI) / 180)),
      ]);
    }
  }
  return out;
}

/** The single (non-wrapping) Mercator world the map is confined to. */
const WORLD_BOUNDS = L.latLngBounds([-85.05, -180], [85.05, 180]);

/** Lowest zoom at which the Mercator world (256·2^z px tall) is at least as
 *  tall as the map, so no empty band ever shows above or below it. A map
 *  wider than the world at that zoom shows the whole world centred instead.
 *  (Kept to whole levels: leaflet.markercluster drops unclustered markers
 *  when the map's minZoom is fractional.) */
function fillZoom(map: L.Map): number {
  const h = map.getSize().y;
  return h > 0 ? Math.max(1, Math.ceil(Math.log2(h / 256))) : 1;
}

/** Where the cases are: the 5th–95th percentile box (ignores a handful of
 *  outliers that would otherwise force a whole-world view) plus the median
 *  point, used as the centre when the box does not fit (portrait phones). */
interface HomeExtent {
  bounds: L.LatLngBounds;
  median: L.LatLngTuple;
}

const FALLBACK_HOME: HomeExtent = {
  bounds: L.latLngBounds([-30, -120], [55, 145]),
  median: [30, 100],
};

function computeHomeExtent(allCases: CaseRecord[]): HomeExtent {
  const lats: number[] = [];
  const lons: number[] = [];
  for (const c of allCases) {
    if (isSecondaryEpisode(c)) continue;
    for (const p of expandPoints(c)) {
      lats.push(p.lat);
      lons.push(p.lon);
    }
  }
  if (lats.length === 0) return FALLBACK_HOME;
  lats.sort((a, b) => a - b);
  lons.sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))];
  return {
    bounds: L.latLngBounds([q(lats, 0.05), q(lons, 0.05)], [q(lats, 0.95), q(lons, 0.95)]),
    median: [q(lats, 0.5), q(lons, 0.5)],
  };
}

/** First view / "back to world" view: fit the case box when it fits at a
 *  zoom that fills the map's height; otherwise (narrow screens) centre on the
 *  median case at that minimum zoom, which on a phone shows East Asia, where
 *  most cases are, instead of the Atlantic. */
function homeView(map: L.Map, home: HomeExtent): [L.LatLngTuple, number] {
  const minZoom = fillZoom(map);
  // getBoundsZoom clamps to minZoom, so measure the box at minZoom directly.
  const box = map
    .project(home.bounds.getNorthEast(), minZoom)
    .subtract(map.project(home.bounds.getSouthWest(), minZoom));
  const size = map.getSize();
  if (Math.abs(box.x) <= size.x && Math.abs(box.y) <= size.y) {
    const c = home.bounds.getCenter();
    return [[c.lat, c.lng], map.getBoundsZoom(home.bounds)];
  }
  return [home.median, minZoom];
}

// Strategy stack (top = applied first):
//
//  1. Imperative Leaflet, not 400+ react-leaflet components
//  2. markerClusterGroup with chunkedLoading + bulk addLayers / removeLayers
//  3. *Diff & patch*: keep a Map<id, marker>; on filter change we only
//     create/destroy the delta. 日本(115) → all(454) becomes "add 339"
//     instead of "destroy 115 + create 454 from scratch".
//  4. Lazy tooltip — HTML is built only when the user actually hovers
//  5. Defer the patch to next animation frame so the click → store
//     update → render path returns immediately (UI feels snappy even
//     while clustering recomputes)
export function MapView() {
  const cases = useFilteredCases();
  // Use ALL cases (not filtered) for jitter computation so a case's display
  // position stays stable regardless of which others are currently visible.
  const allCases = useStore((s) => s.cases);
  const country = useStore((s) => s.country);
  const followupCaseIds = useStore((s) => s.followupCaseIds);
  const followupIndex = useStore((s) => s.followupIndex);
  const focus = useStore((s) => s.focusCase);
  const focusRef = useRef(focus);
  focusRef.current = focus;

  const displayCoords = useMemo(
    () => buildDisplayCoords(allCases),
    [allCases],
  );
  const homeExtent = useMemo(() => computeHomeExtent(allCases), [allCases]);
  const homeRef = useRef(homeExtent);
  homeRef.current = homeExtent;

  // How many episodes each multi-part group has, so the collapsed marker's
  // tooltip can say "共 N 集".
  const episodeGroupSize = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of allCases) {
      if (c.episodeGroup) m.set(c.episodeGroup, (m.get(c.episodeGroup) ?? 0) + 1);
    }
    return m;
  }, [allCases]);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clusterRef = useRef<any>(null);
  // Persistent {video id → marker} so we can patch instead of rebuild.
  const markerMapRef = useRef<Map<string, L.CircleMarker>>(new Map());

  // Init once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      minZoom: 1,
      // One world, no repeated copies: panning stops hard at the date line
      // east and west and at the Mercator edge north and south.
      maxBounds: WORLD_BOUNDS,
      maxBoundsViscosity: 1.0,
      preferCanvas: true,
      // A wider hit area than the default 0 so small dots are tappable.
      renderer: L.canvas({ tolerance: 8 }),
      zoomControl: true,
    });
    map.setMinZoom(fillZoom(map));
    map.setView(...homeView(map, homeRef.current));
    // Esri "World Dark Gray Base" — free, no API key, keeps the dark theme.
    // (CARTO's basemaps.cartocdn.com now serves an "API KEY REQUIRED"
    // watermark tile for keyless requests, which broke the map.)
    L.tileLayer(
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution:
          'Tiles &copy; <a href="https://www.esri.com/">Esri</a> — Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
        maxNativeZoom: 16, // Esri Dark Gray tops out at z16; upscale beyond
        maxZoom: 18,
        noWrap: true,
        bounds: WORLD_BOUNDS,
      },
    ).addTo(map);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cluster = (L as any).markerClusterGroup({
      maxClusterRadius: 40,
      showCoverageOnHover: false,
      // Clusters persist at every zoom so a jittered stack (≤3km ring, see
      // buildDisplayCoords) reads as one numbered cluster until it actually
      // separates. Clicking zooms to its bounds; anything still overlapping
      // at max zoom fans out instead.
      spiderfyOnMaxZoom: true,
      chunkedLoading: true,
      removeOutsideVisibleBounds: true,
      iconCreateFunction: (cluster: { getChildCount: () => number }) => {
        const n = cluster.getChildCount();
        const size = n < 10 ? 30 : n < 50 ? 36 : n < 200 ? 44 : 52;
        const label = `${n} 件案件，點擊放大`;
        const icon = L.divIcon({
          html: `<div class="u2b-cluster" aria-hidden="true"><span>${n}</span></div>`,
          className: "u2b-cluster-wrap",
          iconSize: L.point(size, size),
        });
        // Name the focusable marker element itself (Leaflet gives it
        // role="button"), so screen readers announce more than a bare number.
        const createIcon = icon.createIcon.bind(icon);
        icon.createIcon = (oldIcon?: HTMLElement) => {
          const el = createIcon(oldIcon);
          el.setAttribute("aria-label", label);
          el.title = label;
          return el;
        };
        return icon;
      },
    });
    cluster.addTo(map);

    mapRef.current = map;
    clusterRef.current = cluster;

    // The map fills whatever the layout leaves it; re-measure whenever that
    // changes (filter sidebar toggled, orientation change, header wrapping…),
    // not only on window resize.
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      map.setMinZoom(fillZoom(map));
    });
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      clusterRef.current = null;
      markerMapRef.current.clear();
    };
  }, []);

  // Patch markers when filtered cases change. Defer to next animation frame
  // so the click that triggered this doesn't have to wait for clustering.
  useEffect(() => {
    const cluster = clusterRef.current;
    if (!cluster) return;

    const handle = requestAnimationFrame(() => {
      const next = new Set<string>();
      const toAdd: L.CircleMarker[] = [];
      const toRemove: L.CircleMarker[] = [];
      const existing = markerMapRef.current;

      // Pass 1: figure out additions. Each case may contribute >1 marker
      // when it carries a `points` array (e.g. cruise compilation).
      for (const c of cases) {
        // Fold secondary episodes into the 上集 marker (see buildDisplayCoords).
        if (isSecondaryEpisode(c)) continue;
        for (const p of expandPoints(c)) {
          next.add(p.key);
          if (existing.has(p.key)) continue;

          const pos = displayCoords.get(p.key) ?? [p.lat, p.lon];
          const color = CASE_TYPE_COLOR[c.caseType];
          // Members-only videos don't report viewCount (membership-gated),
          // so the usual log10(views) radius would shrink them to a
          // sub-pixel dot. Give them a fixed mid-size and render hollow
          // (no fill, dashed stroke) so they read as "locked / different"
          // at a glance.
          const radius = c.memberOnly
            ? 5
            : 1.5 + Math.log10(Math.max(1, c.viewCount)) * 0.8;
          // Cases with researched developments after the video get a white
          // ring (fill keeps the case-type colour).
          const hasFollowup = followupCaseIds.has(c.id);
          const m = L.circleMarker(pos, {
            radius: hasFollowup ? Math.max(radius, 4) : radius,
            color: hasFollowup ? "#f8fafc" : color,
            fillColor: color,
            fillOpacity: c.memberOnly ? 0 : 0.6,
            weight: hasFollowup ? 2 : c.memberOnly ? 1.5 : 1,
            dashArray: c.memberOnly ? "2,2" : undefined,
          });
          const tooltipCity = p.city ?? "?";
          const memberBadge = c.memberOnly
            ? `<span style="margin-left:6px;padding:1px 5px;border-radius:3px;background:rgba(251,191,36,0.18);color:#fbbf24;font-size:10px;">🔒 會員</span>`
            : "";
          const epCount = c.episodeGroup ? episodeGroupSize.get(c.episodeGroup) ?? 0 : 0;
          const episodeBadge =
            epCount > 1
              ? `<div style="font-size:11px;color:#38bdf8;">📑 多集案件 · 共 ${epCount} 集</div>`
              : "";
          const nAfter = followupAfterCount(c, followupIndex, allCases);
          const followupBadge =
            nAfter > 0
              ? `<div style="font-size:11px;color:#f8fafc;">✦ 影片後有 ${nAfter} 則後續進展</div>`
              : "";
          m.bindTooltip(
            () =>
              `<div style="font-size:11px;color:#a3e635;text-transform:uppercase;letter-spacing:.05em;">
                  ${CASE_TYPE_LABEL[c.caseType]} · ${STATUS_LABEL[c.status]}${memberBadge}
                </div>
                <div style="font-size:12px;font-weight:700;color:#f3f4f6;">${escapeHtml(c.caseName)}</div>
                <div style="font-size:11px;color:#9ca3af;">${escapeHtml(tooltipCity)} · ${escapeHtml(String(c.crimeYear ?? "?"))}</div>${episodeBadge}${followupBadge}`,
            { direction: "top", offset: [0, -2], opacity: 0.95, sticky: true },
          );
          m.on("click", () => focusRef.current(c.id));
          existing.set(p.key, m);
          toAdd.push(m);
        }
      }

      // Pass 2: figure out removals
      for (const [key, m] of existing) {
        if (next.has(key)) continue;
        toRemove.push(m);
        existing.delete(key);
      }

      // Bulk apply both deltas — markercluster batches these properly.
      if (toRemove.length > 0) cluster.removeLayers(toRemove);
      if (toAdd.length > 0) cluster.addLayers(toAdd);
    });

    return () => cancelAnimationFrame(handle);
  }, [cases]);

  // Fly to the selected country's *geographic* centre (or back to the world)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!country) {
      map.flyTo(...homeView(map, homeRef.current), { duration: 0.6 });
      return;
    }
    const geo = COUNTRY_GEO[country];
    if (geo) {
      map.flyTo([geo.lat, geo.lon], geo.zoom, { duration: 0.8 });
    }
  }, [country]);

  const resetView = () => {
    const map = mapRef.current;
    if (map) map.flyTo(...homeView(map, homeRef.current), { duration: 0.6 });
  };

  return (
    // `isolate` keeps Leaflet's internal z-indexes (panes 400, controls 1000)
    // inside this box so page overlays (filter sheet, drawer) stack above.
    <div className="relative isolate min-w-0 flex-1">
      <div ref={containerRef} className="absolute inset-0" />
      {cases.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-6 z-[500] flex justify-center px-4">
          <div className="flex items-center gap-2 rounded-md border border-ink-700 bg-ink-900/95 px-4 py-2 text-sm text-gray-300 shadow-lg">
            <SearchX className="h-4 w-4 text-accent-danger" /> 沒有符合條件的案件
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={resetView}
        title="返回世界視野（保留篩選）"
        className="absolute right-3 top-3 z-[500] flex h-9 w-9 items-center justify-center rounded-md border border-ink-700 bg-ink-900/90 text-gray-300 shadow-lg backdrop-blur transition hover:border-accent-neon hover:text-accent-neon"
      >
        <Globe2 className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Post-video event count for a marker. A multi-part case's marker stands for
 *  every episode; episodes of one case are usually researched with the same
 *  timeline, so take the largest count rather than double-counting. */
function followupAfterCount(
  c: CaseRecord,
  index: FollowupIndex | null,
  allCases: CaseRecord[],
): number {
  if (!index) return 0;
  if (!c.episodeGroup) return index[c.id]?.afterVideo ?? 0;
  return allCases
    .filter((x) => x.episodeGroup === c.episodeGroup)
    .reduce((n, x) => Math.max(n, index[x.id]?.afterVideo ?? 0), 0);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (m) =>
    m === "&"
      ? "&amp;"
      : m === "<"
        ? "&lt;"
        : m === ">"
          ? "&gt;"
          : m === '"'
            ? "&quot;"
            : "&#39;",
  );
}
