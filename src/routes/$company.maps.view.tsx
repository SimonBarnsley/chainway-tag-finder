import { wildcardTest } from "@/lib/csv-safe";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Map as MapIcon, ArrowLeft, Pencil, RefreshCw, MapPin, Search, X } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { AuthGuard } from "@/components/AuthGuard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import {
  type AntennaZone,
  parseZoneShape,
  polygonPointsAttr,
  jitteredPointForEpc,
  zoneCenter,
  capacityColor,
} from "@/lib/map-zones";

export const Route = createFileRoute("/$company/maps/view")({
  component: ViewPage,
  head: () => ({ meta: [{ title: "Company Floor Plan \u2014 Live RFID Map \u2014 ScanLoc8" },{ name: "description", content: "Live view of RFID tags plotted on the company-wide floor plan." },{ property: "og:title", content: "Company Floor Plan \u2014 Live RFID Map \u2014 ScanLoc8" },{ property: "og:description", content: "Live view of RFID tags plotted on the company-wide floor plan." },{ property: "og:type", content: "website" },{ name: "twitter:card", content: "summary" }] }),
});

interface ScanRow {
  id: string;
  epc: string;
  location: string | null;
  last_seen: string;
}

interface LocationRow {
  id: string;
  name: string;
}

interface ItemInfo {
  name: string | null;
  sku: string | null;
  description: string | null;
}

// Pins for any tag whose latest scan location matches a zone (no time cutoff).
// Recent scans get a "live" pulse; older ones render as static pins.
const LIVE_WINDOW_MS = 5 * 60 * 1000;

/**
 * Wildcard match: supports `*` (any chars) and `?` (single char).
 * If the query has no wildcard chars, it acts as a case-insensitive substring match.
 */
function wildcardMatch(value: string | null | undefined, query: string): boolean {
  if (!value) return false;
  const v = value.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (q.includes("*") || q.includes("?")) {
    return wildcardTest(v, q.slice(0, 200));
  }
  return v.includes(q);
}

function ViewPage() {
  return (
    <AuthGuard>
      <Viewer />
    </AuthGuard>
  );
}

function Viewer() {
  const { company } = Route.useParams();
  const { companySlug, isAdmin, isLoading: authLoading } = useAuth();

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [zones, setZones] = useState<AntennaZone[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [scans, setScans] = useState<ScanRow[]>([]);
  const [itemByEpc, setItemByEpc] = useState<Map<string, ItemInfo>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredEpc, setHoveredEpc] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const hasLoadedRef = useRef(false);
  const fetchAll = useCallback(async () => {
    if (authLoading) return;
    if (!companySlug) {
      setLoadError("Company details could not be loaded. Please refresh or sign in again.");
      setLoading(false);
      return;
    }
    // Only show the loading message on the first load; background refreshes
    // keep the current map on screen instead of blanking it every 15 seconds.
    if (!hasLoadedRef.current) setLoading(true);
    setLoadError(null);
    try {
      const [mapRes, locRes] = await Promise.all([
        supabase
          .from("location_maps")
          .select("id, image_path, image_width, image_height")
          .eq("company_slug", companySlug)
          .is("location_id", null)
          .maybeSingle(),
        supabase
          .from("locations")
          .select("id, name")
          .eq("company_slug", companySlug),
      ]);
      if (mapRes.error) throw mapRes.error;
      if (locRes.error) throw locRes.error;

      setLocations(locRes.data ?? []);

      if (!mapRes.data) {
        setImageUrl(null);
        setImgDims(null);
        setZones([]);
        return;
      }

      const { data: pub } = supabase.storage
        .from("location-maps")
        .getPublicUrl(mapRes.data.image_path);
      setImageUrl(pub.publicUrl);
      setImgDims({ w: mapRes.data.image_width, h: mapRes.data.image_height });

      const { data: zd, error: ze } = await supabase
        .from("antenna_zones")
        .select("*")
        .eq("map_id", mapRes.data.id)
        .not("location_id", "is", null);
      if (ze) throw ze;
      setZones((zd ?? []) as AntennaZone[]);

      const { data: sd, error: se } = await supabase
        .from("rfid_scans")
        .select("id, epc, location, last_seen")
        .eq("company_slug", companySlug)
        .not("location", "is", null)
        .order("last_seen", { ascending: false })
        .limit(2000);
      if (se) throw se;
      // Deduplicate to the latest scan per EPC so each tag pins once.
      const seen = new Set<string>();
      const dedup: ScanRow[] = [];
      for (const s of sd ?? []) {
        if (seen.has(s.epc)) continue;
        seen.add(s.epc);
        dedup.push(s);
      }
      setScans(dedup);

      // Lookup item info (name/sku/description) for each EPC via tag_items -> items.
      const epcs = dedup.map((s) => s.epc);
      if (epcs.length === 0) {
        setItemByEpc(new Map());
      } else {
        const { data: tagRows, error: tagErr } = await supabase
          .from("tag_items")
          .select("epc, items:item_id(name, sku, description)")
          .eq("company_slug", companySlug)
          .in("epc", epcs);
        if (tagErr) throw tagErr;
        const m = new Map<string, ItemInfo>();
        type TagRow = {
          epc: string;
          items: { name: string | null; sku: string | null; description: string | null } | null;
        };
        for (const row of (tagRows ?? []) as unknown as TagRow[]) {
          if (!row.items) continue;
          m.set(row.epc, {
            name: row.items.name,
            sku: row.items.sku,
            description: row.items.description,
          });
        }
        setItemByEpc(m);
      }
    } catch (err: unknown) {
      setLoadError("The floor plan could not be loaded. Please try Refresh; this does not mean it has been deleted.");
      if (!hasLoadedRef.current) {
        toast.error(err instanceof Error ? err.message : "Failed to load map");
      }
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
    }
  }, [companySlug, authLoading]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Auto-refresh tag data every 15s as a safety net on top of realtime.
  useEffect(() => {
    const t = setInterval(() => {
      fetchAll();
    }, 15000);
    return () => clearInterval(t);
  }, [fetchAll]);

  // Realtime
  useEffect(() => {
    if (!companySlug) return;
    const channel = supabase
      .channel(`rfid-scans-company-map`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rfid_scans",
          filter: `company_slug=eq.${companySlug}`,
        },
        (payload) => {
          const newRow = (payload.new ?? null) as ScanRow | null;
          const oldRow = (payload.old ?? null) as { id?: string } | null;
          setScans((prev) => {
            if (payload.eventType === "DELETE" && oldRow?.id) {
              return prev.filter((s) => s.id !== oldRow.id);
            }
            if (!newRow || !newRow.location) return prev;
            // Keep one row per EPC (latest wins).
            const filtered = prev.filter((s) => s.epc !== newRow.epc);
            return [newRow, ...filtered].slice(0, 2000);
          });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [companySlug]);


  // location name -> zone
  const zoneByLocationName = useMemo(() => {
    const nameById = new Map(locations.map((l) => [l.id, l.name.toLowerCase()]));
    const m = new Map<string, AntennaZone>();
    for (const z of zones) {
      if (!z.location_id) continue;
      const name = nameById.get(z.location_id);
      if (!name) continue;
      m.set(name, z);
    }
    return m;
  }, [zones, locations]);

  const pins = useMemo(() => {
    const out: Array<{
      epc: string;
      x: number;
      y: number;
      color: string;
      zoneId: string;
      lastSeen: string;
      isLive: boolean;
      matchesSearch: boolean;
      item: ItemInfo | null;
    }> = [];
    const liveCutoff = Date.now() - LIVE_WINDOW_MS;
    const q = search.trim();
    for (const s of scans) {
      if (!s.location) continue;
      const z = zoneByLocationName.get(s.location.toLowerCase());
      if (!z) continue;
      const item = itemByEpc.get(s.epc) ?? null;
      if (!item) continue;
      const matches =
        !q ||
        wildcardMatch(s.epc, q) ||
        wildcardMatch(item?.sku ?? null, q) ||
        wildcardMatch(item?.description ?? null, q) ||
        wildcardMatch(item?.name ?? null, q);
      const shape = parseZoneShape(z);
      const p = jitteredPointForEpc(shape, s.epc);
      out.push({
        epc: s.epc,
        x: p.x,
        y: p.y,
        color: z.color,
        zoneId: z.id,
        lastSeen: s.last_seen,
        isLive: new Date(s.last_seen).getTime() >= liveCutoff,
        matchesSearch: matches,
        item,
      });
    }
    return out;
  }, [scans, zoneByLocationName, itemByEpc, search]);

  const visiblePins = useMemo(
    () => (search.trim() ? pins.filter((p) => p.matchesSearch) : pins),
    [pins, search],
  );

  const renderWidth = 1000;
  const renderHeight = imgDims ? Math.round((imgDims.h / imgDims.w) * renderWidth) : 700;

  const zoneCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of visiblePins) m.set(p.zoneId, (m.get(p.zoneId) ?? 0) + 1);
    return m;
  }, [visiblePins]);

  const locationNameById = new Map(locations.map((l) => [l.id, l.name]));

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <main className="flex-1 px-4 py-4 space-y-4 max-w-5xl mx-auto w-full">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link to="/$company/maps" params={{ company }}>
              <Button variant="ghost" size="sm" className="h-8 gap-1">
                <ArrowLeft className="h-4 w-4" /> Maps
              </Button>
            </Link>
            <MapIcon className="h-5 w-5 text-primary shrink-0" />
            <h1 className="text-lg font-bold text-foreground truncate">
              Company Floor Plan — Live
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-8 gap-1" onClick={fetchAll}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>
        </div>

        {authLoading || loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : loadError && !imageUrl ? (
          <p role="alert" className="text-sm text-destructive">{loadError}</p>
        ) : !imageUrl ? (
          <Card>
            <CardContent className="p-6 text-center">
              <MapIcon className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">
                No company floor plan uploaded yet
              </p>
              {isAdmin && (
                <Link to="/$company/maps/edit" params={{ company }}>
                  <Button size="sm" className="mt-3 gap-1">
                    <Pencil className="h-3.5 w-3.5" /> Set up map
                  </Button>
                </Link>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardContent className="p-3 flex flex-wrap items-center gap-3 text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
                  </span>
                  <span className="text-foreground font-medium">Live</span>
                </span>
                <span className="text-muted-foreground">
                  {search.trim()
                    ? `${visiblePins.length} of ${pins.length} tag${pins.length === 1 ? "" : "s"}`
                    : `${pins.length} tag${pins.length === 1 ? "" : "s"} (${pins.filter((p) => p.isLive).length} live)`}
                  {" · "}
                  {zones.length} zone{zones.length === 1 ? "" : "s"}
                </span>
                <div className="ml-auto flex items-center gap-1.5 w-full sm:w-auto sm:min-w-[280px]">
                  <div className="relative flex-1">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search SKU, description, EPC (use * ?)"
                      className="h-8 pl-7 pr-7 text-xs"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                        aria-label="Clear search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="overflow-hidden">
              <CardContent className="p-0 relative">
                <div
                  className="relative w-full"
                  style={{ aspectRatio: `${renderWidth} / ${renderHeight}` }}
                >
                  <img
                    src={imageUrl}
                    alt="Company floor plan"
                    className="absolute inset-0 w-full h-full object-contain bg-muted select-none pointer-events-none"
                    draggable={false}
                  />
                  <svg
                    viewBox={`0 0 ${renderWidth} ${renderHeight}`}
                    className="absolute inset-0 w-full h-full"
                  >
                    {zones.map((z) => {
                      const shape = parseZoneShape(z);
                      const count = zoneCounts.get(z.id) ?? 0;
                      const max = z.max_capacity ?? 0;
                      const pct = max > 0 ? Math.min(100, Math.round((count / max) * 100)) : 0;
                      const fill = capacityColor(pct);
                      return (
                        <g key={`shape-${z.id}`}>
                          {shape.kind === "rect" ? (
                            <rect
                              x={shape.x * renderWidth}
                              y={shape.y * renderHeight}
                              width={shape.w * renderWidth}
                              height={shape.h * renderHeight}
                              fill={fill}
                              fillOpacity={0.4}
                              stroke={z.color}
                              strokeWidth={2}
                            />
                          ) : (
                            <polygon
                              points={polygonPointsAttr(
                                shape.points,
                                renderWidth,
                                renderHeight,
                              )}
                              fill={fill}
                              fillOpacity={0.4}
                              stroke={z.color}
                              strokeWidth={2}
                            />
                          )}
                        </g>
                      );
                    })}

                    {pins.map((p) => {
                      const cx = p.x * renderWidth;
                      const cy = p.y * renderHeight;
                      const isHover = hoveredEpc === p.epc;
                      const dimmed = search.trim() !== "" && !p.matchesSearch;
                      const highlighted = search.trim() !== "" && p.matchesSearch;
                      return (
                        <g
                          key={p.epc}
                          onMouseEnter={() => setHoveredEpc(p.epc)}
                          onMouseLeave={() => setHoveredEpc(null)}
                          style={{ cursor: "pointer" }}
                          opacity={dimmed ? 0.15 : 1}
                        >
                          {isHover && (
                            <circle cx={cx} cy={cy} r={14} fill={p.color} fillOpacity={0.25} />
                          )}
                          {highlighted && (
                            <circle cx={cx} cy={cy} r={11} fill="none" stroke={p.color} strokeWidth={2.5}>
                              <animate attributeName="r" values="9;16;9" dur="1.2s" repeatCount="indefinite" />
                              <animate attributeName="stroke-opacity" values="1;0;1" dur="1.2s" repeatCount="indefinite" />
                            </circle>
                          )}
                          {p.isLive && !dimmed && (
                            <circle cx={cx} cy={cy} r={7} fill={p.color} fillOpacity={0.5}>
                              <animate attributeName="r" values="7;14;7" dur="1.6s" repeatCount="indefinite" />
                              <animate attributeName="fill-opacity" values="0.5;0;0.5" dur="1.6s" repeatCount="indefinite" />
                            </circle>
                          )}
                          <circle
                            cx={cx}
                            cy={cy}
                            r={highlighted ? 8 : 7}
                            fill={p.color}
                            stroke="white"
                            strokeWidth={2}
                            opacity={p.isLive ? 1 : 0.85}
                          />
                          <circle cx={cx} cy={cy} r={2.5} fill="white" />
                        </g>
                      );
                    })}

                    {zones.map((z) => {
                      const shape = parseZoneShape(z);
                      const c = zoneCenter(shape);
                      const count = zoneCounts.get(z.id) ?? 0;
                      const max = z.max_capacity ?? 0;
                      const pct = max > 0 ? Math.min(100, Math.round((count / max) * 100)) : null;
                      const label = pct !== null ? `${pct}%` : count > 0 ? `${count}` : "";
                      if (!label) return null;
                      return (
                        <g key={`label-${z.id}`} pointerEvents="none">
                          <text
                            x={c.x * renderWidth}
                            y={c.y * renderHeight + 6}
                            fill={z.color}
                            stroke="white"
                            strokeWidth={3}
                            paintOrder="stroke"
                            fontSize={20}
                            fontWeight={700}
                            textAnchor="middle"
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}

                    {hoveredEpc &&
                      (() => {
                        const p = pins.find((x) => x.epc === hoveredEpc);
                        if (!p) return null;
                        const cx = p.x * renderWidth;
                        const cy = p.y * renderHeight;
                        const line1 =
                          p.item?.name ||
                          p.item?.sku ||
                          p.item?.description ||
                          "(unlinked tag)";
                        const line2 = p.epc;
                        const labelW = Math.max(200, Math.max(line1.length, line2.length) * 7);
                        const tx = Math.min(
                          renderWidth - labelW - 8,
                          Math.max(8, cx - labelW / 2),
                        );
                        const ty = cy - 52 < 8 ? cy + 14 : cy - 52;
                        return (
                          <g pointerEvents="none">
                            <rect
                              x={tx}
                              y={ty}
                              width={labelW}
                              height={42}
                              rx={4}
                              fill="rgba(15,23,42,0.92)"
                            />
                            <text
                              x={tx + 8}
                              y={ty + 16}
                              fill="white"
                              fontSize={12}
                              fontWeight={600}
                            >
                              {line1}
                            </text>
                            <text
                              x={tx + 8}
                              y={ty + 33}
                              fill="white"
                              fontSize={11}
                              fontFamily="monospace"
                              opacity={0.85}
                            >
                              {line2}
                            </text>
                          </g>
                        );
                      })()}
                  </svg>
                </div>
              </CardContent>
            </Card>

            {zones.length === 0 && (
              <Card>
                <CardContent className="p-4 text-center text-xs text-muted-foreground">
                  <MapPin className="h-5 w-5 mx-auto mb-1.5 text-muted-foreground" />
                  No locations mapped yet. Use the Edit button to add zones.
                </CardContent>
              </Card>
            )}
          </>
        )}
      </main>
    </div>
  );
}
