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
      city: p.label || p.city || c.city,
    }));
  }
  if (c.lat != null && c.lon != null) {
    return [
      {
        caseId: c.id,
        key: c.id,
        lat: c.lat,
        lon: c.lon,
        city: c.city,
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
// distributed on a small circle around it (radius scales with √count, so
// 21 cases on the US centroid spread across ~75km, still inside the
// country). Single-point cases keep their real coords.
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
    // Tighter than the previous 0.15·√n. With 0.07: n=2 → 0.10° (≈11km),
    // n=12 → 0.24° (≈27km), n=21 → 0.32° (≈36km). Big enough to be
    // visibly separated at country zoom (≥6) but always inside the
    // country, never flung out to a neighbour.
    const radius = Math.min(0.4, 0.07 * Math.sqrt(group.length));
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

const WORLD_CENTER: L.LatLngTuple = [20, 0];

/** Zoom that shows (most of) the world in this container: at z2 the world is
 *  1024px wide, which crops the Americas and Asia off a portrait phone, so
 *  narrow maps use z1 (512px). */
function worldZoom(el: HTMLElement): number {
  return el.clientWidth < 640 ? 1 : 2;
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
      center: WORLD_CENTER,
      zoom: worldZoom(containerRef.current),
      minZoom: 1,
      worldCopyJump: false,
      maxBounds: L.latLngBounds([-85, -210], [85, 210]),
      maxBoundsViscosity: 1.0,
      preferCanvas: true,
      zoomControl: true,
    });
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
      },
    ).addTo(map);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cluster = (L as any).markerClusterGroup({
      maxClusterRadius: 40,
      showCoverageOnHover: false,
      // No spiderfy: jittered display coords already separate stacked
      // points naturally as the user zooms in.
      spiderfyOnMaxZoom: false,
      // At country-zoom and beyond, every marker is shown individually.
      // (zoomToBoundsOnClick still kicks in at lower zooms when a cluster
      // is clicked, so the experience is: click cluster → zoom in → dots.)
      disableClusteringAtZoom: 6,
      chunkedLoading: true,
      removeOutsideVisibleBounds: true,
      iconCreateFunction: (cluster: { getChildCount: () => number }) => {
        const n = cluster.getChildCount();
        const size = n < 10 ? 30 : n < 50 ? 36 : n < 200 ? 44 : 52;
        return L.divIcon({
          html: `<div class="u2b-cluster"><span>${n}</span></div>`,
          className: "u2b-cluster-wrap",
          iconSize: L.point(size, size),
        });
      },
    });
    cluster.addTo(map);

    mapRef.current = map;
    clusterRef.current = cluster;

    // The map fills whatever the layout leaves it; re-measure whenever that
    // changes (filter sidebar toggled, orientation change, header wrapping…),
    // not only on window resize.
    const ro = new ResizeObserver(() => map.invalidateSize());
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
            ? 4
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
          const tooltipCity = p.city ?? c.city ?? "?";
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
                <div style="font-size:11px;color:#9ca3af;">${escapeHtml(tooltipCity)} · ${c.crimeYear ?? "?"}</div>${episodeBadge}${followupBadge}`,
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
      map.flyTo(WORLD_CENTER, worldZoom(map.getContainer()), { duration: 0.6 });
      return;
    }
    const geo = COUNTRY_GEO[country];
    if (geo) {
      map.flyTo([geo.lat, geo.lon], geo.zoom, { duration: 0.8 });
    }
  }, [country]);

  const resetView = () => {
    const map = mapRef.current;
    map?.flyTo(WORLD_CENTER, worldZoom(map.getContainer()), { duration: 0.6 });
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
