"use client";

import { useState, useRef, useCallback, useEffect, useMemo, startTransition } from "react";
import { Globe, Home, Plus, Minus, Flag, Settings, BookOpen } from "lucide-react";
import { loadTerritories, Territory, coordToPixel } from "@/lib/utils";
import TerritoryOverlay from "@/components/TerritoryOverlay";
import LandViewOverlay from "@/components/LandViewOverlay";
import TerritoryInfoPanel from "@/components/TerritoryInfoPanel";
import TerritorySearch from "@/components/TerritorySearch";
import TerritoryHoverPanel from "@/components/TerritoryHoverPanel";
import TradeRoutesOverlay from "@/components/TradeRoutesOverlay";
import GuildTerritoryCount from "@/components/GuildTerritoryCount";
import MapModeSelector from "@/components/MapModeSelector";
import { ChronicleData, allianceColorsAt, allianceTimelineSpans, chronicleEventColor } from "@/lib/chronicle";
import type { TimelineEventMarker } from "@/components/HistoryTimeline";
import dynamic from "next/dynamic";

// Panels not needed for first paint load as separate chunks when first shown
const MapSettings = dynamic(() => import("@/components/MapSettings"), { ssr: false });
const MapHistoryControls = dynamic(() => import("@/components/MapHistoryControls"), { ssr: false });
const FactionPanel = dynamic(() => import("@/components/FactionPanel"), { ssr: false });
const ChroniclePanel = dynamic(() => import("@/components/ChroniclePanel"), { ssr: false });
const ConflictFinder = dynamic(() => import("@/components/ConflictFinder"), { ssr: false });
const PixiMap = dynamic(() => import("@/components/PixiMap"), { ssr: false });
import OnboardingTour from "@/components/OnboardingTour";
import WarStateBanner from "@/components/WarStateBanner";
import { useOnboardingTour } from "@/hooks/useOnboardingTour";
import MAP_TOUR_STEPS from "@/lib/map-tour-steps";
import { TerritoryVerboseData, TerritoryExternalsData } from "@/lib/connection-calculator";
import { useTerritoryPrecomputation } from "@/hooks/useTerritoryPrecomputation";
import { useSeasons } from "@/hooks/useSeasons";
import { buildInitialOwnerMap, buildSnapshotAt, expandSnapshot } from "@/lib/history-data";
import { HISTORY_CELL_MS, historyCellStart, useMapHistoryData } from "@/hooks/useMapHistoryData";
import { shouldRenderTerritory } from "@/lib/retired-territories";
import { isReconstructed, reconstructAt, RECONSTRUCTION_END } from "@/lib/reconstruction";
import { ROL_UPDATE_CUTOFF_MS } from "@/lib/territory-abbreviations";
import { mapLog, mapError, mapTime, timedFetch } from "@/lib/map-logger";
import { fetchVerboseData } from "@/lib/verbose-data-client";
import { computeLandViewClusters } from "@/lib/territoryComputation";
import type { PaintPixiMap } from "@/lib/pixi-map-scene";

const MAP_NATIVE_WIDTH = 4262;
const MAP_NATIVE_HEIGHT = 6644;
const STEP_MS = 10 * 60 * 1000;
const EMPTY_TERRITORIES: Record<string, Territory> = {};

type MapPoint = { x: number; y: number };
type MapBounds = { left: number; top: number; right: number; bottom: number };
type WheelZoom = { anchor: MapPoint; targetScale: number; lastFrame: number };
type PixiJump = { from: MapPoint; to: MapPoint; fromZoom: number; toZoom: number; start: number };

// ---------------------------------------------------------------------------
// Old Realm of Light underlay (history mode, pre-Jan-2021 only).
//
// The original RoL region was deleted in the Jan 2021 rework; its territory
// boxes are drawn from archived coordinates, shifted south so they fit the
// current map image. This art (a period render of the old island, blue
// background keyed out) is drawn beneath those boxes, and a page-background
// cover hides the current map's NEW RoL inset art for those timestamps.
// World-coord boxes: [east/north] → [west/south].
// ---------------------------------------------------------------------------
const OLD_ROL_ART_RECT = (() => {
  const [x1, y1] = coordToPixel([105, -6631]);
  const [x2, y2] = coordToPixel([-1495, -5981]);
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
})();
const NEW_ROL_COVER_RECT = (() => {
  const [x1, y1] = coordToPixel([-400, -6634]);
  const [x2, y2] = coordToPixel([-1560, -5620]);
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
})();
const OLD_REALM = { cover: NEW_ROL_COVER_RECT, art: OLD_ROL_ART_RECT };

function fitMap(width: number, height: number) {
  const scale = Math.min(width / MAP_NATIVE_WIDTH, height / MAP_NATIVE_HEIGHT);
  return {
    scale,
    position: { x: (width - MAP_NATIVE_WIDTH * scale) / 2, y: (height - MAP_NATIVE_HEIGHT * scale) / 2 },
  };
}

function zoomAroundPoint(position: MapPoint, anchor: MapPoint, scaleChange: number): MapPoint {
  return {
    x: anchor.x - (anchor.x - position.x) * scaleChange,
    y: anchor.y - (anchor.y - position.y) * scaleChange,
  };
}


/**
 * Merge fresh territory data into the previous record, reusing the previous
 * object for any territory whose content is unchanged. Preserved identities
 * let memoized overlays skip re-rendering on the periodic live poll.
 */
function mergePreservingIdentity(
  prev: Record<string, Territory>,
  next: Record<string, Territory>,
): Record<string, Territory> {
  const nextKeys = Object.keys(next);
  // Never wipe the map on a transient fetch failure (empty payload)
  if (nextKeys.length === 0) return prev;
  let changed = Object.keys(prev).length !== nextKeys.length;
  const out: Record<string, Territory> = {};
  for (const name of nextKeys) {
    const p = prev[name];
    const n = next[name];
    if (p && JSON.stringify(p) === JSON.stringify(n)) {
      out[name] = p;
    } else {
      out[name] = n;
      changed = true;
    }
  }
  return changed ? out : prev;
}

export function MapPageContent({ initialMode, initialLayer }: { initialMode?: 'live' | 'history'; initialLayer?: 'chronicle' | 'factions' } = {}) {
  // Store minimum scale in a ref
  const minScaleRef = useRef(0.1);
  
  // Touch state for mobile
  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const lastTouchDistanceRef = useRef<number | null>(null);
  const [isTouching, setIsTouching] = useState(false);
  
  // Check if device is mobile
  const [isMobile, setIsMobile] = useState(false);
  
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);
  
  // Prevent browser zoom (Ctrl+wheel, pinch) in map view
  useEffect(() => {
    const preventZoom = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    };
    window.addEventListener("wheel", preventZoom, { passive: false });

    // Safari (iOS and macOS) ignores `touch-action: none` for pinch and instead
    // fires these non-standard gesture events, zooming the whole page. They are
    // the only way to stop it, and they must be non-passive to be preventable.
    const preventGesture = (e: Event) => e.preventDefault();
    document.addEventListener("gesturestart", preventGesture, { passive: false });
    document.addEventListener("gesturechange", preventGesture, { passive: false });
    document.addEventListener("gestureend", preventGesture, { passive: false });

    return () => {
      window.removeEventListener("wheel", preventZoom);
      document.removeEventListener("gesturestart", preventGesture);
      document.removeEventListener("gesturechange", preventGesture);
      document.removeEventListener("gestureend", preventGesture);
    };
  }, []);
  const [scale, setScale] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [lastPanPoint, setLastPanPoint] = useState({ x: 0, y: 0 });

  const scaleRef = useRef(1);
  const positionRef = useRef({ x: 0, y: 0 });
  const cameraRef = useRef<HTMLDivElement>(null);
  const mapImageRef = useRef<HTMLImageElement>(null);
  const oldRealmImageRef = useRef<HTMLImageElement>(null);
  const cameraSizeRef = useRef({ width: 0, height: 0 });
  const pixiPaintRef = useRef<PaintPixiMap | null>(null);
  const pixiJumpRef = useRef<PixiJump | null>(null);
  const [pixiEnabled, setPixiEnabled] = useState(false);
  const [pixiReady, setPixiReady] = useState(false);
  const labelScaleRef = useRef(1);
  const renderBoundsRef = useRef<MapBounds | null>(null);
  const [renderBounds, setRenderBounds] = useState<MapBounds | null>(null);
  const wheelZoomRef = useRef<WheelZoom | null>(null);
  const transformRafRef = useRef<number | null>(null);
  const saveTransformRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPixiEnabled(new URLSearchParams(window.location.search).get('renderer') !== 'svg');
  }, []);

  const getMapView = useCallback(() => ({
    ...positionRef.current, ...cameraSizeRef.current, zoom: scaleRef.current,
  }), []);

  const queueTransform = useCallback(function queueTransform() {
    if (transformRafRef.current !== null) return;
    transformRafRef.current = requestAnimationFrame(time => {
      transformRafRef.current = null;
      const camera = cameraRef.current;
      if (!camera) return;
      const wheel = wheelZoomRef.current;
      if (wheel) {
        const previousScale = scaleRef.current;
        const elapsed = Math.max(1, time - wheel.lastFrame);
        wheel.lastFrame = time;
        const remaining = (wheel.targetScale - previousScale) * Math.exp(-elapsed / 30);
        const settled = Math.abs(remaining) < previousScale * 0.001;
        const zoom = settled ? wheel.targetScale : wheel.targetScale - remaining;
        positionRef.current = zoomAroundPoint(positionRef.current, wheel.anchor, zoom / previousScale);
        scaleRef.current = zoom;
        if (settled) wheelZoomRef.current = null;
      }
      const jump = pixiJumpRef.current;
      if (jump) {
        const progress = Math.max(0, Math.min(1, (time - jump.start) / 800));
        const ease = 1 - (1 - progress) ** 3;
        positionRef.current = {
          x: jump.from.x + (jump.to.x - jump.from.x) * ease,
          y: jump.from.y + (jump.to.y - jump.from.y) * ease,
        };
        scaleRef.current = jump.fromZoom + (jump.toZoom - jump.fromZoom) * ease;
        if (progress === 1) pixiJumpRef.current = null;
      }

      const view = getMapView();
      if (pixiPaintRef.current) pixiPaintRef.current(view);
      else updateSvgCamera(camera, view);

      if (saveTransformRef.current) clearTimeout(saveTransformRef.current);
      if (wheelZoomRef.current || pixiJumpRef.current) {
        saveTransformRef.current = null;
        queueTransform();
        return;
      }
      saveTransformRef.current = setTimeout(() => {
        localStorage.setItem('map-position', JSON.stringify(positionRef.current));
        localStorage.setItem('map-scale', scaleRef.current.toString());
        saveTransformRef.current = null;
      }, 300);
    });

    function updateSvgCamera(camera: HTMLDivElement, { x, y, zoom, width, height }: ReturnType<typeof getMapView>) {
      const firstTransform = camera.style.visibility !== 'visible';
      camera.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      camera.style.visibility = 'visible';

      if (labelScaleRef.current !== zoom && (!wheelZoomRef.current ||
          Math.abs(zoom / labelScaleRef.current - 1) >= 0.12)) {
        labelScaleRef.current = zoom;
        if (firstTransform) setScale(zoom);
        else startTransition(() => setScale(zoom));
      }
      const left = -x / zoom;
      const top = -y / zoom;
      const right = left + width / zoom;
      const bottom = top + height / zoom;
      const previous = renderBoundsRef.current;
      if (!previous || left < previous.left || top < previous.top ||
          right > previous.right || bottom > previous.bottom ||
          previous.right - previous.left > 2.5 * width / zoom + 200) {
        const padX = Math.max(100, width / (4 * zoom));
        const padY = Math.max(100, height / (4 * zoom));
        const bounds = { left: left - padX, top: top - padY, right: right + padX, bottom: bottom + padY };
        renderBoundsRef.current = bounds;
        setRenderBounds(bounds);
      }

    }
  }, [getMapView]);

  const handlePixiRenderer = useCallback((paint: PaintPixiMap | null) => {
    pixiPaintRef.current = paint;
    setPixiReady(!!paint);
    queueTransform();
  }, [queueTransform]);

  const applyTransform = useCallback((pos: MapPoint | null, scl: number | null) => {
    wheelZoomRef.current = null;
    pixiJumpRef.current = null;
    if (pos) positionRef.current = pos;
    if (scl !== null) scaleRef.current = scl;
    queueTransform();
  }, [queueTransform]);

  useEffect(() => () => {
    if (transformRafRef.current !== null) {
      cancelAnimationFrame(transformRafRef.current);
      // Must clear the ref, not just cancel. Under StrictMode's mount/unmount/
      // remount the same ref object survives, so leaving a stale id here makes
      // applyTransform's `=== null` guard permanently false and every pan, zoom
      // and region-jump silently stops updating.
      transformRafRef.current = null;
    }
    if (saveTransformRef.current) clearTimeout(saveTransformRef.current);
    wheelZoomRef.current = null;
    pixiJumpRef.current = null;
    if (animTimeoutRef.current) {
      clearTimeout(animTimeoutRef.current);
      animTimeoutRef.current = null;
    }
  }, []);

  // ── Animated transforms (region/guild zoom, reset view) ────────────────
  // One tracked timeout for the whole animation lifecycle. Each animated jump
  // previously scheduled its own untracked setTimeout(…, 2000) against a 0.8s
  // transition, so a second jump within that window let the FIRST timeout turn
  // the transition off mid-flight — the map snapped to its target instantly or
  // partway through the motion. The oversized window also left the transition
  // active long after the motion ended, so panning/zooming right after a jump
  // rubber-banded and then snapped.
  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startAnimatedTransform = useCallback((pos: { x: number; y: number }, scl: number) => {
    if (pixiPaintRef.current) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyTransform(pos, scl);
        return;
      }
      wheelZoomRef.current = null;
      pixiJumpRef.current = { from: positionRef.current, to: pos, fromZoom: scaleRef.current, toZoom: scl, start: performance.now() };
      queueTransform();
      return;
    }
    if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);
    setIsAnimating(true);
    applyTransform(pos, scl);
    // Just past the 0.8s transition — manual control returns as soon as the
    // motion actually finishes
    animTimeoutRef.current = setTimeout(() => {
      setIsAnimating(false);
      animTimeoutRef.current = null;
      applyTransform(null, null);
    }, 850);
  }, [applyTransform, queueTransform]);

  const cancelAnimation = useCallback(() => {
    pixiJumpRef.current = null;
    if (animTimeoutRef.current === null) return;
    clearTimeout(animTimeoutRef.current);
    animTimeoutRef.current = null;
    const camera = cameraRef.current;
    if (camera && !pixiPaintRef.current) {
      const transform = getComputedStyle(camera).transform;
      const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
      scaleRef.current = matrix.a;
      positionRef.current = { x: matrix.e, y: matrix.f };
      camera.classList.remove('map-camera-animated');
      camera.style.transform = transform;
    }
    setIsAnimating(false);
  }, []);
  const [selectedTerritoryName, setSelectedTerritoryName] = useState<string | null>(null);
  const [hoveredTerritoryName, setHoveredTerritoryName] = useState<string | null>(null);
  const tooltipAnchorRef = useRef<HTMLDivElement>(null);
  const [showTerritories, setShowTerritories] = useState(true);
  const [showTimeOutlines, setShowTimeOutlines] = useState(true);
  const [showLandView, setShowLandView] = useState(false);
  const [showResourceOutlines, setShowResourceOutlines] = useState(false);
  const [showGuildNames, setShowGuildNames] = useState(true);
  const [showTradeRoutes, setShowTradeRoutes] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [opaqueFill, setOpaqueFill] = useState(false);
  const [showFactions, setShowFactions] = useState(initialLayer === 'factions');
  // Chronicle layer — community-maintained alliances & events (see lib/chronicle).
  // One toggle drives everything: the panel, the alliance coloring and the
  // timeline event markers.
  const [showChronicle, setShowChronicle] = useState(initialLayer === 'chronicle');
  const [chronicleData, setChronicleData] = useState<ChronicleData | null>(null);
  const [showConflictFinder, setShowConflictFinder] = useState(false);
  const [conflictBounds, setConflictBounds] = useState<{ start: Date; end: Date } | null>(null);
  const [isConflictFocused, setIsConflictFocused] = useState(false);
  const [factions, setFactions] = useState<Record<string, { name: string; color: string; guilds: string[] }>>({});
  const [territories, setTerritories] = useState<Record<string, Territory>>({});
  const [guildColors, setGuildColors] = useState<Record<string, string>>({});
  const [verboseData, setVerboseData] = useState<Record<string, TerritoryVerboseData> | null>(null);
  const [externalsData, setExternalsData] = useState<TerritoryExternalsData | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [showRegionMenu, setShowRegionMenu] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Container dimensions tracked as state so children get a stable object
  // (reading containerRef.current during render produced a new object per render)
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | undefined>(undefined);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      cameraSizeRef.current = { width, height };
      setContainerSize(prev => (prev && prev.width === width && prev.height === height) ? prev : { width, height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // History mode state
  const [viewMode, setViewMode] = useState<'live' | 'history'>(initialMode ?? 'live');
  const landView = viewMode === 'live' && showLandView;

  const seasons = useSeasons(viewMode === 'history');
  const [historyTimestamp, setHistoryTimestamp] = useState<Date | null>(null);
  const historyTimestampRef = useRef<Date | null>(null);
  const linkedHistoryDate = useRef<Date | null>(null);
  const useSavedHistoryDate = useRef(true);

  // First-visit tour of the history view's controls (replayable via ? button)
  const tour = useOnboardingTour(viewMode === 'history', MAP_TOUR_STEPS, 'map_history_tour_complete');

  // (Re)fetch chronicle data each time the layer is opened, so exec edits and
  // deletions show up without a page reload; existing data stays while loading
  useEffect(() => {
    if (!showChronicle) return;
    let cancelled = false;
    timedFetch('static', '/api/chronicle')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setChronicleData(data);
      })
      .catch((error) => mapError('static', 'Failed to load chronicle data', error));
    return () => { cancelled = true; };
  }, [showChronicle]);

  // The moment the chronicle should describe: the history cursor, or "now" live
  const chronicleTimeMs = useMemo(() => {
    if (viewMode === 'history' && historyTimestamp) return historyTimestamp.getTime();
    return Date.now();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, historyTimestamp, showChronicle]);

  // Chronicle events → timeline markers
  const chronicleEventMarkers = useMemo<TimelineEventMarker[]>(() => {
    if (!showChronicle || !chronicleData) return [];
    return chronicleData.events.map((e) => ({
      id: e.id,
      title: e.title,
      color: chronicleEventColor(e.eventType),
      startMs: Date.parse(e.startsAt),
      endMs: e.endsAt ? Date.parse(e.endsAt) : null,
    }));
  }, [showChronicle, chronicleData]);

  // Chronicle alliances → timeline lifetime bands
  const chronicleAllianceSpans = useMemo(() => {
    if (!showChronicle || !chronicleData) return [];
    return allianceTimelineSpans(chronicleData.alliances);
  }, [showChronicle, chronicleData]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(10);
  const {
    range: historyRange, metadata: historyMetadata, snapshot: initialSnapshot, cells: historyCells,
    archiveProgress, loadRange, loadMetadata, preloadSnapshot, loadCell, hasCell,
    ensureExchangeData, reset: resetHistoryData,
  } = useMapHistoryData();
  const historyBounds = useMemo(
    () => historyRange ? { ...historyRange, ...historyMetadata } : null,
    [historyRange, historyMetadata],
  );

  // All known guilds from guild_prefixes table (fetched once on mount)
  const [allKnownGuilds, setAllKnownGuilds] = useState<{ name: string; prefix: string }[]>([]);

  // Track hovered guild for land view tooltip
  const [hoveredGuildInfo, setHoveredGuildInfo] = useState<{ name: string; area: number } | null>(null);

  // Handle guild hover from LandViewOverlay
  const handleGuildHover = useCallback((guildName: string | null, landArea: number) => {
    if (guildName) {
      setHoveredGuildInfo({ name: guildName, area: landArea });
    } else {
      setHoveredGuildInfo(null);
    }
  }, []);

  // Format area for display (e.g., "1.2M m²" or "500K m²")
  const formatArea = (area: number): string => {
    if (area >= 1_000_000) {
      return `${(area / 1_000_000).toFixed(1)}M m²`;
    } else if (area >= 1_000) {
      return `${(area / 1_000).toFixed(0)}K m²`;
    }
    return `${area.toFixed(0)} m²`;
  };

  // Helper function to clamp scale between min and max values
  const clampScale = useCallback((value: number): number => {
    const minScale = minScaleRef.current;
    return Math.max(minScale, Math.min(213, value));
  }, []);

  const guildListRequested = useRef(false);
  useEffect(() => {
    if ((!showFactions && !showChronicle) || guildListRequested.current) return;
    guildListRequested.current = true;
    fetch('/api/guilds/list')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.guilds) {
          const list: { name: string; prefix: string }[] = [];
          for (let i = 0; i < data.guilds.length; i++) {
            list.push({ name: data.guilds[i], prefix: data.prefixes[i] || '' });
          }
          setAllKnownGuilds(list);
        }
      })
      .catch((err) => console.error('Failed to fetch guild list:', err));
  }, [showFactions, showChronicle]);

  // Load cached position and scale from localStorage
  useEffect(() => {
    const cachedPosition = localStorage.getItem('map-position');
    const cachedScale = localStorage.getItem('map-scale');
    const cachedShowTerritories = localStorage.getItem('mapShowTerritories');
    const cachedShowTimeOutlines = localStorage.getItem('mapShowTimeOutlines');

    const { width, height } = cameraSizeRef.current;
    const fitted = fitMap(width, height);
    minScaleRef.current = fitted.scale || minScaleRef.current;
    let position = fitted.position;
    let zoom = fitted.scale || minScaleRef.current;
    if (cachedPosition && cachedScale) {
      try {
        const parsed = JSON.parse(cachedPosition);
        const savedZoom = Number(cachedScale);
        if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y) &&
            Number.isFinite(savedZoom) && savedZoom >= minScaleRef.current) {
          position = parsed;
          zoom = savedZoom;
        }
      } catch (error) {
        console.error('Failed to parse cached position:', error);
      }
    }
    applyTransform(position, clampScale(zoom));
    setIsInitialized(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clampScale, applyTransform]);

  // Save map settings to localStorage
  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowTerritories', String(showTerritories));
    }
  }, [showTerritories, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowTimeOutlines', String(showTimeOutlines));
    }
  }, [showTimeOutlines, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowLandView', String(showLandView));
    }
  }, [showLandView, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowResourceOutlines', String(showResourceOutlines));
    }
  }, [showResourceOutlines, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowGuildNames', String(showGuildNames));
    }
  }, [showGuildNames, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowTradeRoutes', String(showTradeRoutes));
    }
  }, [showTradeRoutes, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapViewMode', viewMode);
    }
  }, [viewMode, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapOpaqueFill', String(opaqueFill));
    }
  }, [opaqueFill, isInitialized]);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('mapShowChronicle', String(showChronicle));
    }
  }, [showChronicle, isInitialized]);

  // Keep the URL in sync with the view: /map (live), /map/history, and
  // /map/history/chronicle|factions when a layer is on (chronicle wins if
  // both are — it also wins the color override). replaceState keeps the
  // component mounted; all three paths render this same component.
  useEffect(() => {
    if (!isInitialized) return;
    const path = viewMode === 'history'
      ? (showChronicle ? '/map/history/chronicle' : showFactions ? '/map/history/factions' : '/map/history')
      : '/map';
    if (window.location.pathname !== path) {
      const renderer = new URLSearchParams(window.location.search).get('renderer');
      window.history.replaceState(null, '', renderer === 'svg' || renderer === 'pixi' ? path + '?renderer=' + renderer : path);
    }
  }, [viewMode, showChronicle, showFactions, isInitialized]);

  // Load guild colors from cached database
  const loadGuildColorsData = async () => {
    try {
      const response = await fetch('/api/guild-colors/cached');
      if (response.ok) {
        const data = await response.json();
        return data.guildColors || {};
      }
      console.warn('Failed to load guild colors from cache');
      return {};
    } catch (error) {
      console.error('Error loading guild colors:', error);
      return {};
    }
  };

  // Load territories verbose data for connection calculations (shared
  // memoized fetch — LandViewOverlay reuses the same promise)
  const loadVerboseData = async (): Promise<Record<string, TerritoryVerboseData>> => {
    try {
      return await fetchVerboseData();
    } catch (error) {
      console.error('Error loading territories verbose data:', error);
      return {};
    }
  };

  // Load territory externals data for HQ external calculations
  const loadExternalsData = async (): Promise<TerritoryExternalsData> => {
    try {
      const response = await fetch('/territory_externals.json');
      if (response.ok) {
        return await response.json();
      }
      console.warn('Failed to load territory externals data');
      return {};
    } catch (error) {
      console.error('Error loading territory externals data:', error);
      return {};
    }
  };

  // Load static data (guild colors, verbose data, externals) - needed for both modes
  useEffect(() => {
    let isMounted = true;

    const loadStaticData = async () => {
      const doneStatic = mapTime('static', 'guild colors + verbose + externals');
      try {
        const [guildColorData, verboseDataResult, externalsDataResult] = await Promise.all([
          loadGuildColorsData(),
          loadVerboseData(),
          loadExternalsData()
        ]);

        if (isMounted) {
          setGuildColors({ ...guildColorData });
          setVerboseData(verboseDataResult);
          setExternalsData(externalsDataResult);
          doneStatic({
            guildColors: Object.keys(guildColorData).length,
            verboseTerritories: Object.keys(verboseDataResult).length,
            externalsTerritories: Object.keys(externalsDataResult).length,
          });
        }
      } catch (error) {
        mapError('static', 'Failed to load static map data', error);
      }
    };

    loadStaticData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Load live territories from API cache (only in live mode)
  useEffect(() => {
    if (viewMode === 'history') return;

    let isMounted = true;

    const loadLiveData = async () => {
      const doneLive = mapTime('live', 'territory poll');
      try {
        const territoryData = await loadTerritories();

        if (isMounted) {
          setTerritories(prev => mergePreservingIdentity(prev, territoryData));
          doneLive({ territories: Object.keys(territoryData).length });
        }
      } catch (error) {
        mapError('live', 'Failed to load live territory data', error);
      }
    };

    loadLiveData();
    const interval = setInterval(loadLiveData, 30000); // 30 seconds to match cache TTL
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [viewMode]);

  const preloadHistory = useCallback(() => {
    void import("@/components/MapHistoryControls").catch(error =>
      mapError('mode', 'Failed to preload history controls', error));
    void loadRange();
  }, [loadRange]);

  useEffect(() => {
    if (initialMode !== 'history') return;
    const value = new URLSearchParams(window.location.search).get('t');
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    const date = new Date(`${value}T12:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) {
      linkedHistoryDate.current = date;
      if (date >= RECONSTRUCTION_END) preloadSnapshot(date);
    }
  }, [initialMode, preloadSnapshot]);

  useEffect(() => {
    if (viewMode !== 'history') return;
    preloadHistory();
    void loadMetadata();
  }, [viewMode, preloadHistory, loadMetadata]);

  useEffect(() => {
    if (viewMode !== 'history' || !historyRange || historyTimestamp) return;
    const earliest = Date.parse(historyRange.earliest);
    const latest = Date.parse(historyRange.latest);
    const linked = linkedHistoryDate.current?.getTime() ?? NaN;
    const saved = useSavedHistoryDate.current ? Date.parse(sessionStorage.getItem('history-slider-position') ?? '') : NaN;
    const target = new Date([linked, saved].find(ms => ms >= earliest && ms <= latest) ?? latest);
    linkedHistoryDate.current = null;
    setHistoryTimestamp(target);
    preloadSnapshot(target);
  }, [viewMode, historyRange, historyTimestamp, preloadSnapshot]);

  useEffect(() => {
    historyTimestampRef.current = historyTimestamp;
    if (historyTimestamp) sessionStorage.setItem('history-slider-position', historyTimestamp.toISOString());
  }, [historyTimestamp]);

  const targetCellStart = viewMode === 'history' && historyTimestamp && !isReconstructed(historyTimestamp)
    ? historyCellStart(historyTimestamp.getTime())
    : null;
  const targetStore = targetCellStart === null ? null : historyCells.get(targetCellStart)?.store ?? null;

  useEffect(() => {
    if (targetCellStart !== null) loadCell(targetCellStart);
  }, [targetCellStart, targetStore, loadCell]);

  useEffect(() => {
    if (!historyRange || !historyTimestamp || targetCellStart === null || !targetStore) return;
    const ms = historyTimestamp.getTime();
    const before = targetCellStart - HISTORY_CELL_MS;
    const after = targetCellStart + HISTORY_CELL_MS;
    const first = Math.max(Date.parse(historyRange.recordedFrom ?? historyRange.earliest), RECONSTRUCTION_END.getTime());
    const latest = Date.parse(historyRange.latest);
    if (after <= latest && after - ms <= Math.max(STEP_MS, playbackSpeed * 60_000 * 3)) {
      loadCell(after, 'low');
    } else if (!isPlaying && before + HISTORY_CELL_MS > first && ms - targetCellStart <= STEP_MS) {
      loadCell(before, 'low');
    }
  }, [historyRange, historyTimestamp, targetCellStart, targetStore, playbackSpeed, isPlaying, loadCell]);

  const handleModeChange = useCallback((mode: 'live' | 'history') => {
    if (mode === 'history') {
      preloadHistory();
      if (viewMode === 'history') return;
      useSavedHistoryDate.current = true;
      mapLog('mode', 'switched to history');
    } else {
      setShowChronicle(false);
      setShowFactions(false);
      setHistoryTimestamp(null);
      setConflictBounds(null);
      setIsConflictFocused(false);
    }
    setViewMode(mode);
    setIsPlaying(false);
  }, [viewMode, preloadHistory]);

  const handleTimeChange = useCallback((date: Date) => {
    if (!historyRange) return;
    const ms = Math.max(Date.parse(historyRange.earliest), Math.min(Date.parse(historyRange.latest), date.getTime()));
    if (Number.isFinite(ms)) setHistoryTimestamp(new Date(ms));
  }, [historyRange]);

  const handleJumpToDate = useCallback((date: Date) => {
    setIsPlaying(false);
    handleTimeChange(date);
  }, [handleTimeChange]);

  const handleConflictJump = useCallback((start: Date, end: Date) => {
    setViewMode('history');
    setIsPlaying(false);
    setHistoryTimestamp(start);
    setConflictBounds({ start, end });
    setIsConflictFocused(true);
  }, []);

  const handleHistoryRefresh = useCallback(() => {
    setIsPlaying(false);
    linkedHistoryDate.current = null;
    useSavedHistoryDate.current = false;
    setHistoryTimestamp(null);
    resetHistoryData();
    void loadRange();
    void loadMetadata();
  }, [resetHistoryData, loadRange, loadMetadata]);

  // Build list of available guilds from ALL sources (for factions panel)
  const availableGuilds = useMemo(() => {
    const seen = new Map<string, string>(); // name -> prefix

    // Source 1: All known guilds from guild_prefixes table
    for (const g of allKnownGuilds) {
      seen.set(g.name, g.prefix);
    }

    // Source 2: Current live territories (may have guilds not yet in guild_prefixes)
    for (const t of Object.values(territories)) {
      if (t.guild?.name && t.guild.name !== 'Unclaimed') {
        seen.set(t.guild.name, t.guild.prefix || seen.get(t.guild.name) || '');
      }
    }

    // Source 3: Guilds already in factions (may have been manually added)
    const store = targetStore;
    const exchangePrefixMap = new Map<string, string>();
    if (store?.data) {
      for (let i = 0; i < store.data.guilds.length; i++) {
        exchangePrefixMap.set(store.data.guilds[i], store.data.prefixes[i]);
      }
    }
    for (const faction of Object.values(factions)) {
      for (const guildName of faction.guilds) {
        if (!seen.has(guildName)) {
          seen.set(guildName, exchangePrefixMap.get(guildName) || '');
        }
      }
    }

    return Array.from(seen.entries())
      .map(([name, prefix]) => ({ name, prefix }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [territories, factions, allKnownGuilds, targetStore]);

  // Compute effective guild colors, overridden by the Chronicle's alliance
  // colors (time-aware) or the user's local faction colors when either layer
  // is active. Unaffiliated guilds become gray so the groups stand out.
  const effectiveGuildColors = useMemo(() => {
    const chronicleActive = showChronicle && !!chronicleData && chronicleData.alliances.length > 0;
    const factionsActive = showFactions && Object.keys(factions).length > 0;
    if (!chronicleActive && !factionsActive) return guildColors;

    // Start by setting ALL known guild color entries to gray.
    // This covers guilds in both live AND history mode snapshots,
    // since guildColors contains every guild from the Wynntils cache.
    const overridden: Record<string, string> = {};
    for (const key of Object.keys(guildColors)) {
      overridden[key] = "#808080";
    }

    // Build a name→prefix map from exchange store for historical guilds
    // that may not be in the live availableGuilds list
    const store = targetStore;
    const exchangePrefixMap = new Map<string, string>();
    if (store?.data) {
      for (let i = 0; i < store.data.guilds.length; i++) {
        exchangePrefixMap.set(store.data.guilds[i], store.data.prefixes[i]);
      }
    }

    const paint = (guildName: string, color: string) => {
      overridden[guildName] = color;
      // Find prefix from live data or exchange store history
      const guild = availableGuilds.find(g => g.name === guildName);
      const prefix = guild?.prefix || exchangePrefixMap.get(guildName) || '';
      if (prefix) {
        overridden[prefix] = color;
      }
    };

    if (chronicleActive) {
      // Alliance membership evaluated at the moment the map is showing
      for (const [guildName, color] of allianceColorsAt(chronicleData!.alliances, chronicleTimeMs)) {
        paint(guildName, color);
      }
    } else {
      for (const faction of Object.values(factions)) {
        for (const guildName of faction.guilds) {
          paint(guildName, faction.color);
        }
      }
    }
    return overridden;
  }, [showFactions, factions, guildColors, availableGuilds, showChronicle, chronicleData, chronicleTimeMs, targetStore]);

  // Precompute land view clusters in background (always running, even when not visible)
  // Uses effectiveGuildColors so faction overrides apply to land view
  const { landViewClusters, workerUnavailable } = useTerritoryPrecomputation({
    territories,
    verboseData,
    guildColors: effectiveGuildColors,
    enabled: true, // Always precompute for instant toggle
  });
  const pixiLandClusters = useMemo(() => pixiReady && landView && workerUnavailable
    ? computeLandViewClusters(territories, verboseData, effectiveGuildColors)
    : landViewClusters, [pixiReady, landView, workerUnavailable, territories, verboseData, effectiveGuildColors, landViewClusters]);

  // Unified snapshot lookup — single binary search derives index + expanded territories.
  const initialOwnerMap = useMemo(() => targetStore && historyMetadata?.initialOwners
    ? buildInitialOwnerMap(historyMetadata.initialOwners, targetStore)
    : undefined, [targetStore, historyMetadata]);

  const historyTerritories = useMemo(() => {
    if (viewMode !== 'history' || !historyBounds || !historyTimestamp || !verboseData) return null;
    if (isReconstructed(historyTimestamp)) {
      const rec = reconstructAt(historyTimestamp, verboseData);
      return rec ? expandSnapshot(rec.territories, verboseData) : EMPTY_TERRITORIES;
    }
    if (initialSnapshot?.timestamp.getTime() === historyTimestamp.getTime()) {
      return expandSnapshot(initialSnapshot.territories, verboseData);
    }
    if (!targetStore) return null;

    const recordedFromSec = historyBounds.recordedFrom
      ? Math.floor(Date.parse(historyBounds.recordedFrom) / 1000) : targetStore.dataStartSec;
    const frame = buildSnapshotAt(targetStore, historyTimestamp, initialOwnerMap, recordedFromSec);
    return frame ? expandSnapshot(frame.territories, verboseData) : EMPTY_TERRITORIES;
  }, [viewMode, historyTimestamp, targetStore, initialOwnerMap, initialSnapshot, verboseData, historyBounds]);

  const isLoadingHistory = viewMode === 'history' && historyTerritories === null;
  const historyOverlayWanted = isLoadingHistory;
  const [showHistoryLoadingOverlay, setShowHistoryLoadingOverlay] = useState(false);
  useEffect(() => {
    if (!historyOverlayWanted) {
      setShowHistoryLoadingOverlay(false);
      return;
    }
    const timer = setTimeout(() => setShowHistoryLoadingOverlay(true), 300);
    return () => clearTimeout(timer);
  }, [historyOverlayWanted]);

  // Step forward/backward handlers — time-based stepping (10 minutes)
  const handleStepForward = useCallback(() => {
    if (!historyTimestamp || !historyBounds) return;
    const nextMs = historyTimestamp.getTime() + STEP_MS;
    const latestMs = new Date(historyBounds.latest).getTime();
    if (nextMs <= latestMs) {
      setHistoryTimestamp(new Date(nextMs));
    }
  }, [historyTimestamp, historyBounds]);

  const handleStepBackward = useCallback(() => {
    if (!historyTimestamp || !historyBounds) return;
    const prevMs = historyTimestamp.getTime() - STEP_MS;
    const earliestMs = new Date(historyBounds.earliest).getTime();
    if (prevMs >= earliestMs) {
      setHistoryTimestamp(new Date(prevMs));
    }
  }, [historyTimestamp, historyBounds]);

  // Jump to absolute start/end of the slider range
  const handleJumpToStart = useCallback(() => {
    if (!historyBounds) return;
    const start = new Date(historyBounds.earliest);
    setHistoryTimestamp(start);
  }, [historyBounds]);

  const handleJumpToEnd = useCallback(() => {
    if (!historyBounds) return;
    const end = new Date(historyBounds.latest);
    setHistoryTimestamp(end);
  }, [historyBounds]);

  // Skip a timestamp forward past any gap it falls inside.
  // Returns the gap's end if inside a gap, or the original time if not.
  const skipGapForward = useCallback((time: Date): Date => {
    const gaps = historyBounds?.gaps;
    if (!gaps || gaps.length === 0) return time;
    const ms = time.getTime();
    for (const gap of gaps) {
      const gapStart = new Date(gap.start).getTime();
      const gapEnd = new Date(gap.end).getTime();
      if (ms >= gapStart && ms <= gapEnd) {
        return new Date(gapEnd);
      }
    }
    return time;
  }, [historyBounds]);

  useEffect(() => {
    if (!isPlaying || viewMode !== 'history' || !historyBounds || !historyMetadata) return;

    const TICK_MS = 100;
    const advanceMs = playbackSpeed * 60_000 * (TICK_MS / 1000);
    const latestMs = Date.parse(historyBounds.latest);
    const interval = setInterval(() => {
      const currentTs = historyTimestampRef.current;
      if (!currentTs) return;

      const nextMs = Math.min(latestMs, skipGapForward(new Date(currentTs.getTime() + advanceMs)).getTime());
      const nextTime = new Date(nextMs);
      if (!isReconstructed(nextTime)) {
        const cell = historyCellStart(nextMs);
        if (!hasCell(cell)) {
          loadCell(cell);
          return;
        }
      }
      historyTimestampRef.current = nextTime;
      setHistoryTimestamp(nextTime);
      if (nextMs === latestMs) setIsPlaying(false);
    }, TICK_MS);
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed, viewMode, historyBounds, historyMetadata, skipGapForward, hasCell, loadCell]);

  const displayTerritories = viewMode === 'history' ? historyTerritories ?? EMPTY_TERRITORIES : territories;
  const canInspectTerritories = showTerritories && !landView;
  const selectedTerritory = canInspectTerritories && selectedTerritoryName && displayTerritories[selectedTerritoryName]
    ? { name: selectedTerritoryName, territory: displayTerritories[selectedTerritoryName] }
    : null;
  const hoveredTerritory = canInspectTerritories && hoveredTerritoryName && displayTerritories[hoveredTerritoryName]
    ? { name: hoveredTerritoryName, territory: displayTerritories[hoveredTerritoryName] }
    : null;


  const territoryEntries = useMemo(() => (
    Object.entries(displayTerritories)
      .filter(([name]) => shouldRenderTerritory(name, viewMode))
      .map(([name, territory]) => {
        const [x1, y1] = coordToPixel(territory.location.start);
        const [x2, y2] = coordToPixel(territory.location.end);
        return { name, territory, left: Math.min(x1, x2), top: Math.min(y1, y2),
          right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
      })
  ), [displayTerritories, viewMode]);

  const searchableTerritories = useMemo(() => territoryEntries.map(({ name }) => name), [territoryEntries]);

  const visibleTerritories = useMemo(() => {
    if (!renderBounds || isAnimating) return territoryEntries;
    return territoryEntries.filter(entry => (
      entry.left <= renderBounds.right && entry.right >= renderBounds.left &&
      entry.top <= renderBounds.bottom && entry.bottom >= renderBounds.top
    ));
  }, [territoryEntries, renderBounds, isAnimating]);

  // Stable Date/gap objects for MapHistoryControls — fresh objects per render
  // would defeat every useMemo inside the timeline
  const historyEarliestDate = useMemo(
    () => (historyBounds ? new Date(historyBounds.earliest) : null),
    [historyBounds]
  );
  const historyLatestDate = useMemo(
    () => (historyBounds ? new Date(historyBounds.latest) : null),
    [historyBounds]
  );
  const historyGapDates = useMemo(
    () => historyBounds?.gaps?.map(g => ({ start: new Date(g.start), end: new Date(g.end) })),
    [historyBounds]
  );

  // No longer need snapshotTimestamps — timeline snaps to 10-min boundaries

  // Prevent body scrolling and overscroll on this page
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = 'auto';
      document.body.style.overscrollBehavior = '';
      document.documentElement.style.overscrollBehavior = '';
    };
  }, []);

  // Handle mouse down for dragging
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return; // Only left click
    wheelZoomRef.current = null;
    cancelAnimation();
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    setLastPanPoint({ x: positionRef.current.x, y: positionRef.current.y });
    e.preventDefault();
  }, [cancelAnimation]);

  // Handle mouse move for dragging
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging) return;

    const deltaX = e.clientX - dragStart.x;
    const deltaY = e.clientY - dragStart.y;

    applyTransform({
      x: lastPanPoint.x + deltaX,
      y: lastPanPoint.y + deltaY
    }, null);
  }, [isDragging, dragStart, lastPanPoint, applyTransform]);

  // Handle mouse up
  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Touch event handlers for mobile
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    wheelZoomRef.current = null;
    cancelAnimation();
    if (e.touches.length === 1) {
      // Single touch - start panning
      setIsTouching(true);
      setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
      setLastPanPoint({ x: positionRef.current.x, y: positionRef.current.y });
    } else if (e.touches.length === 2) {
      // Two touches - start pinch zoom
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      const distance = Math.sqrt(
        Math.pow(touch2.clientX - touch1.clientX, 2) +
        Math.pow(touch2.clientY - touch1.clientY, 2)
      );
      lastTouchDistanceRef.current = distance;
      setIsTouching(false); // Disable panning during pinch
    }
  }, [cancelAnimation]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 1 && isTouching && touchStart) {
      // Single touch - pan
      const deltaX = e.touches[0].clientX - touchStart.x;
      const deltaY = e.touches[0].clientY - touchStart.y;

      applyTransform({
        x: lastPanPoint.x + deltaX,
        y: lastPanPoint.y + deltaY
      }, null);
    } else if (e.touches.length === 2 && lastTouchDistanceRef.current && containerRef.current) {
      // Two touches - pinch zoom
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      const distance = Math.sqrt(
        Math.pow(touch2.clientX - touch1.clientX, 2) +
        Math.pow(touch2.clientY - touch1.clientY, 2)
      );

      const rect = containerRef.current.getBoundingClientRect();
      const centerX = (touch1.clientX + touch2.clientX) / 2 - rect.left;
      const centerY = (touch1.clientY + touch2.clientY) / 2 - rect.top;

      const prevScale = scaleRef.current;
      const zoomFactor = distance / lastTouchDistanceRef.current;
      const newScale = clampScale(prevScale * zoomFactor);
      applyTransform(zoomAroundPoint(positionRef.current, { x: centerX, y: centerY }, newScale / prevScale), newScale);
      lastTouchDistanceRef.current = distance;
    }
  }, [isTouching, touchStart, lastPanPoint, clampScale, applyTransform]);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      // Lifting one finger out of a pinch. Re-seat the pan baseline on the
      // finger still down, otherwise panning stayed dead until the user lifted
      // off entirely and touched again.
      lastTouchDistanceRef.current = null;
      setIsTouching(true);
      setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
      setLastPanPoint({ x: positionRef.current.x, y: positionRef.current.y });
      return;
    }
    setIsTouching(false);
    setTouchStart(null);
    lastTouchDistanceRef.current = null;
  }, []);

  // Handle wheel zoom. Attached as a NATIVE non-passive listener (effect
  // below) rather than React's onWheel: React registers wheel handlers as
  // passive, so the preventDefault() here silently failed and logged
  // "Unable to preventDefault inside passive event listener" on every tick.
  const handleWheel = useCallback((e: WheelEvent, reduceMotion: boolean) => {
    const container = containerRef.current;
    if (!container) return;
    const mode = e.deltaMode;
    const delta = e.deltaY * (mode === WheelEvent.DOM_DELTA_LINE ? 16 :
      mode === WheelEvent.DOM_DELTA_PAGE ? cameraSizeRef.current.height : 1);
    if (!delta) return;

    e.preventDefault();
    cancelAnimation();
    const rect = container.getBoundingClientRect();
    const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const scale = scaleRef.current;
    const pending = wheelZoomRef.current;
    const continuing = pending && Math.sign(pending.targetScale - scale) === Math.sign(-delta);
    const sensitivity = e.ctrlKey ? 0.008 : 0.001;
    const targetScale = clampScale((continuing ? pending.targetScale : scale) * Math.exp(-delta * sensitivity));
    if (targetScale === scale || reduceMotion || pixiPaintRef.current) {
      applyTransform(zoomAroundPoint(positionRef.current, anchor, targetScale / scale), targetScale);
      return;
    }

    wheelZoomRef.current = { anchor, targetScale, lastFrame: pending?.lastFrame ?? performance.now() };
    queueTransform();
  }, [applyTransform, cancelAnimation, clampScale, queueTransform]);

  // Native non-passive wheel listener on the map container (see handleWheel)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onWheel = (e: WheelEvent) => {
      // Skip wheel events from map UI panels (chronicle, factions, settings,
      // territory leaders…): this native listener runs during the real bubble
      // phase, before any React-level stopPropagation, and its preventDefault
      // would kill the panel's own wheel scrolling.
      if (!e.target || !(e.target as Element).closest('.guild-territory-count, [data-map-ui]')) {
        handleWheel(e, reducedMotion.matches);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [handleWheel]);

  // Zoom controls
  const zoomIn = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const prevScale = scaleRef.current;
    const prevPosition = positionRef.current;
    const newScale = clampScale(prevScale * 1.2);
    const scaleChange = newScale / prevScale;

    applyTransform({
      x: centerX - (centerX - prevPosition.x) * scaleChange,
      y: centerY - (centerY - prevPosition.y) * scaleChange
    }, newScale);
  }, [clampScale, applyTransform]);

  const zoomOut = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const prevScale = scaleRef.current;
    const prevPosition = positionRef.current;
    const newScale = clampScale(prevScale * 0.8);
    const scaleChange = newScale / prevScale;

    applyTransform({
      x: centerX - (centerX - prevPosition.x) * scaleChange,
      y: centerY - (centerY - prevPosition.y) * scaleChange
    }, newScale);
  }, [clampScale, applyTransform]);

  const resetView = useCallback(() => {
    const { width, height } = cameraSizeRef.current;
    if (!width || !height) return;
    const fitted = fitMap(width, height);
    startAnimatedTransform(fitted.position, fitted.scale);
  }, [startAnimatedTransform]);

  useEffect(() => {
    if (!containerSize?.width || !containerSize.height) return;
    const fitted = fitMap(containerSize.width, containerSize.height);
    const wasFitted = scaleRef.current === minScaleRef.current;
    minScaleRef.current = fitted.scale;
    if (wasFitted || scaleRef.current < fitted.scale) {
      applyTransform(fitted.position, fitted.scale);
    } else {
      applyTransform(null, null);
    }
  }, [applyTransform, containerSize]);

  const handleTerritoryClick = useCallback((name: string) => {
    setSelectedTerritoryName(name);
  }, []);

  const searchToTerritory = useCallback((name: string) => {
    const entry = territoryEntries.find(territory => territory.name === name);
    const { width, height } = cameraSizeRef.current;
    if (!entry || !width || !height) return;

    const fit = Math.min(width * 0.56 / (entry.right - entry.left), height * 0.5 / (entry.bottom - entry.top));
    const zoom = clampScale(Math.min(fit, Math.max(scaleRef.current, 1)));
    setShowTerritories(true);
    if (landView) setShowLandView(false);
    setSelectedTerritoryName(name);
    startAnimatedTransform({
      x: width / 2 - (entry.left + entry.right) / 2 * zoom,
      y: height / 2 - (entry.top + entry.bottom) / 2 * zoom,
    }, zoom);
  }, [territoryEntries, landView, clampScale, startAnimatedTransform]);

  const handleTerritoryHover = useCallback((name: string) => {
    setHoveredTerritoryName(name);
  }, []);

  const handleTerritoryLeave = useCallback(() => {
    setHoveredTerritoryName(null);
  }, []);
  const pixiShowing = pixiEnabled && pixiReady;
  const compactHistoryTools = viewMode === 'history' && (isMobile || (containerSize?.width ?? Infinity) < 1120);
  const historyTimestampMs = viewMode === 'history' ? historyTimestamp?.getTime() ?? null : null;
  const oldRealm = historyTimestampMs !== null && historyTimestampMs < ROL_UPDATE_CUTOFF_MS ? OLD_REALM : null;

  // Handle guild click to zoom to guild territories.
  // Searches the DISPLAYED territories: in history mode the guild's holdings
  // come from the historical snapshot, not the live map — filtering the live
  // set found nothing there and the click silently did nothing.
  const handleGuildZoom = useCallback((guildName: string) => {
    if (!containerRef.current) return;

    const guildTerritories = Object.values(displayTerritories).filter(
      territory => territory.guild.name === guildName
    );

    if (guildTerritories.length === 0) return;

    // Calculate bounding box of all guild territories
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    guildTerritories.forEach(territory => {
      const start = territory.location.start;
      const end = territory.location.end;
      minX = Math.min(minX, start[0], end[0]);
      minY = Math.min(minY, start[1], end[1]);
      maxX = Math.max(maxX, start[0], end[0]);
      maxY = Math.max(maxY, start[1], end[1]);
    });

    // Convert coordinates to pixels
    const topLeftPixel = coordToPixel([minX, minY]);
    const bottomRightPixel = coordToPixel([maxX, maxY]);

    // Calculate dimensions
    const boundingWidth = bottomRightPixel[0] - topLeftPixel[0];
    const boundingHeight = bottomRightPixel[1] - topLeftPixel[1];
    const boundingCenterX = (topLeftPixel[0] + bottomRightPixel[0]) / 2;
    const boundingCenterY = (topLeftPixel[1] + bottomRightPixel[1]) / 2;

    // Calculate scale to fit bounding box with some padding
    const containerRect = containerRef.current.getBoundingClientRect();
    const padding = 100; // pixels of padding around the territories
    const scaleX = (containerRect.width - padding * 2) / boundingWidth;
    const scaleY = (containerRect.height - padding * 2) / boundingHeight;
    const newScale = clampScale(Math.min(scaleX, scaleY));

    // Calculate position to center the bounding box
    const newPosition = {
      x: containerRect.width / 2 - boundingCenterX * newScale,
      y: containerRect.height / 2 - boundingCenterY * newScale
    };

    startAnimatedTransform(newPosition, newScale);
  }, [displayTerritories, clampScale, startAnimatedTransform]);

  // Region zoom presets (game coordinates: [minX, minZ, maxX, maxZ])
  // Region zoom presets — game coords [X, Z] where more negative Z = further north on map
  const REGION_BOUNDS: Record<string, { minX: number; minZ: number; maxX: number; maxZ: number }> = {
    Wynn:  { minX: -800, minZ: -2225, maxX: 1400, maxZ: -75 },
    // Scorpion Nest top-left (-2173,-5603) → Raiders' Airbase bottom-right (1558,-4253) + padding
    Gavel: { minX: -2275, minZ: -5700, maxX: 1660, maxZ: -4150 },
    // Barren Sands bottom-right (1450,-2170) → Entrance to Gavel top-left (-2048,-4403) + wide L/R margins
    Ocean: { minX: -2250, minZ: -4500, maxX: 1650, maxZ: -2100 },
  };

  const zoomToRegion = useCallback((regionName: string) => {
    if (!containerRef.current) return;
    const bounds = REGION_BOUNDS[regionName];
    if (!bounds) return;

    const topLeftPixel = coordToPixel([bounds.minX, bounds.minZ]);
    const bottomRightPixel = coordToPixel([bounds.maxX, bounds.maxZ]);

    const boundingWidth = Math.abs(bottomRightPixel[0] - topLeftPixel[0]);
    const boundingHeight = Math.abs(bottomRightPixel[1] - topLeftPixel[1]);
    const boundingCenterX = (topLeftPixel[0] + bottomRightPixel[0]) / 2;
    const boundingCenterY = (topLeftPixel[1] + bottomRightPixel[1]) / 2;

    const containerRect = containerRef.current.getBoundingClientRect();
    const padding = 100;
    const scaleX = (containerRect.width - padding * 2) / boundingWidth;
    const scaleY = (containerRect.height - padding * 2) / boundingHeight;
    const newScale = clampScale(Math.min(scaleX, scaleY));

    const newPosition = {
      x: containerRect.width / 2 - boundingCenterX * newScale,
      y: containerRect.height / 2 - boundingCenterY * newScale,
    };

    startAnimatedTransform(newPosition, newScale);
    setShowRegionMenu(false);
  }, [clampScale, startAnimatedTransform]);

  return (
    <main className="map-opaque-chrome map-viewport" style={{
      position: 'fixed',
      top: '5.5rem',
      left: 0,
      width: '100%',
      overflow: 'hidden',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      cursor: isDragging ? 'grabbing' : 'grab',
    }}>
      {/* SSR-inlined: starts the territory fetch while the JS bundle is still
          downloading/parsing, instead of waiting for hydration. Consumed once
          by loadTerritories(). */}
      {initialMode !== 'history' && <script dangerouslySetInnerHTML={{ __html:
        `window.__earlyTerritories=fetch('/api/territories',{headers:{'Accept':'application/json'}}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});`
      }} />}
      <div style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '0.25rem'
      }}>
        {/* Map Container */}
        <div
          ref={containerRef}
          className="map-container"
          style={{
            width: 'calc(100vw - 0.5rem)',
            height: '100%',
            border: '2px solid var(--border-color)',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            position: 'relative',
            cursor: isDragging ? 'grabbing' : 'grab',
            background: 'var(--bg-card)'
            // touch-action: none comes from .map-container so the browser
            // stops claiming pinch/pan before our handlers see them.
          }}
          onPointerMove={(e) => {
            const anchor = tooltipAnchorRef.current;
            if (!anchor || e.pointerType === 'touch') return;
            const left = e.clientX + 272 > window.innerWidth;
            const up = e.clientY + 245 > window.innerHeight;
            anchor.style.left = `${e.clientX + (left ? -12 : 12)}px`;
            anchor.style.top = `${e.clientY + (up ? -12 : 12)}px`;
            anchor.style.transform = `translate(${left ? '-100%' : '0'}, ${up ? '-100%' : '0'})`;
          }}
          onMouseDown={(e) => {
            // Only handle mouse events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleMouseDown(e);
            }
          }}
          onMouseMove={(e) => {
            // Only handle mouse events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleMouseMove(e);
            }
          }}
          onMouseUp={(e) => {
            // Only handle mouse events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleMouseUp();
            }
          }}
          onMouseLeave={(e) => {
            // Only handle mouse events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleMouseUp();
            }
          }}
          onTouchStart={(e) => {
            // Only handle touch events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleTouchStart(e);
            }
          }}
          onTouchMove={(e) => {
            // Only handle touch events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleTouchMove(e);
            }
          }}
          onTouchEnd={(e) => {
            // Only handle touch events if they're not from the guild territory panel
            if (!e.target || !(e.target as Element).closest('.guild-territory-count')) {
              handleTouchEnd(e);
            }
          }}
        >
          {/* Map and Territory Overlays (both transformed together) */}
          <div
            ref={cameraRef}
            className={isAnimating ? 'map-camera-animated' : undefined}
            style={{
              position: 'absolute',
              display: pixiShowing ? 'none' : undefined,
              transformOrigin: '0 0',
              width: MAP_NATIVE_WIDTH,
              height: MAP_NATIVE_HEIGHT,
              cursor: isDragging ? 'grabbing' : 'grab',
              // Hidden until the client restores the cached (or fitted)
              // transform — the SSR/pre-hydration paint would otherwise show
              // the raw untransformed map at native scale
              visibility: 'hidden',
            }}
          >
            <img
              ref={mapImageRef}
              src="/images/map/fruma_map.v3.webp"
              alt="Wynncraft Map"
              width={MAP_NATIVE_WIDTH}
              height={MAP_NATIVE_HEIGHT}
              fetchPriority="high"
              decoding="async"
              draggable={false}
              style={{
                position: 'absolute', top: 0, left: 0,
                pointerEvents: 'none', userSelect: 'none', imageRendering: 'crisp-edges', willChange: 'transform',
              }}
            />
            {/* Old Realm of Light underlay — for pre-Jan-2021 history the
                current map's new-RoL inset is covered with the page background
                and the archived old-island render is drawn in its place */}
            {oldRealm && (
              <>
                <div style={{
                  position: 'absolute',
                  left: NEW_ROL_COVER_RECT.left,
                  top: NEW_ROL_COVER_RECT.top,
                  width: NEW_ROL_COVER_RECT.width,
                  height: NEW_ROL_COVER_RECT.height,
                  background: 'var(--bg-card)',
                  zIndex: 1,
                  pointerEvents: 'none',
                }} />
                <img
                  ref={oldRealmImageRef}
                  src="/images/map/old-realm-of-light.v1.webp"
                  alt=""
                  draggable={false}
                  style={{
                    position: 'absolute',
                    left: OLD_ROL_ART_RECT.left,
                    top: OLD_ROL_ART_RECT.top,
                    width: OLD_ROL_ART_RECT.width,
                    height: OLD_ROL_ART_RECT.height,
                    zIndex: 2,
                    pointerEvents: 'none',
                    userSelect: 'none',
                  }}
                />
              </>
            )}
            {/* Territory Overlays - positioned in map pixel coordinates */}
            {!pixiShowing && showTerritories && !landView && (
              <svg
                data-territory-layer
                width={MAP_NATIVE_WIDTH}
                height={MAP_NATIVE_HEIGHT}
                shapeRendering="geometricPrecision"
                textRendering="geometricPrecision"
                style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 100 }}
              >
                {visibleTerritories.map(({ name, territory }) => (
                  <TerritoryOverlay
                    key={name}
                    name={name}
                    territory={territory}
                    scale={scale}
                    isDragging={isDragging}
                    selected={name === selectedTerritoryName}
                    hovered={name === hoveredTerritoryName && !isDragging}
                    onClick={handleTerritoryClick}
                    onMouseEnter={handleTerritoryHover}
                    onMouseLeave={handleTerritoryLeave}
                    guildColors={effectiveGuildColors}
                    showTimeOutlines={viewMode === 'live' && showTimeOutlines}
                    showResourceOutlines={viewMode === 'live' && showResourceOutlines}
                    showGuildNames={viewMode === 'live' || showGuildNames}
                    verboseData={verboseData?.[name] ?? null}
                    opaqueFill={opaqueFill}
                    fallbackColor={showFactions ? '#808080' : '#FFFFFF'}
                  />
                ))}
              </svg>
            )}
            {/* Land View Overlay - merged guild territories */}
            {!pixiShowing && showTerritories && landView && (
              <LandViewOverlay
                territories={displayTerritories}
                verboseData={verboseData}
                guildColors={effectiveGuildColors}
                scale={scale}
                precomputedClusters={landViewClusters}
                onHoverGuild={handleGuildHover}
                opaqueFill={opaqueFill}
              />
            )}
            {/* Trade routes - only show when enabled, territories are visible, and Land View is off.
                Anchored to the DISPLAYED territories (historical snapshot in
                history mode) and era-selected by timestamp — no routes render
                before 1.20 introduced them (lib/trade-routes.ts). */}
            {!pixiShowing && showTradeRoutes && showTerritories && !landView && (viewMode === 'live' || historyTimestampMs !== null) && (
              <TradeRoutesOverlay
                territories={displayTerritories}
                verboseData={verboseData}
                timestampMs={historyTimestampMs}
              />
            )}
          </div>

          {pixiEnabled && (
            <PixiMap
              imageRef={mapImageRef}
              oldRealmImageRef={oldRealmImageRef}
              oldRealm={oldRealm}
              getView={getMapView}
              onRenderer={handlePixiRenderer}
              entries={territoryEntries}
              territories={displayTerritories}
              guildColors={effectiveGuildColors}
              verboseData={verboseData}
              showTerritories={showTerritories}
              showTimeOutlines={viewMode === 'live' && showTimeOutlines}
              showResources={viewMode === 'live' && showResourceOutlines}
              showGuildNames={viewMode === 'live' || showGuildNames}
              showTradeRoutes={showTradeRoutes}
              isHistory={viewMode === 'history'}
              historyTimestamp={historyTimestampMs}
              landView={landView}
              landClusters={pixiLandClusters}
              fallbackColor={showFactions ? '#808080' : '#FFFFFF'}
              opaqueFill={opaqueFill}
              selectedName={selectedTerritoryName}
              onHover={handleTerritoryHover}
              onLeave={handleTerritoryLeave}
              onSelect={handleTerritoryClick}
              onHoverGuild={handleGuildHover}
            />
          )}

          {/* History loading overlay — shown when loading history data takes
              more than a beat (see showHistoryLoadingOverlay's delay) */}
          {showHistoryLoadingOverlay && historyOverlayWanted && (
            <div style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0, 0, 0, 0.4)',
              zIndex: 15,
              pointerEvents: 'none',
            }}>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '1.5rem 2rem',
                background: 'var(--bg-card)',
                borderRadius: '0.75rem',
                border: '1px solid var(--border-color)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
              }}>
                <div style={{
                  width: '24px',
                  height: '24px',
                  border: '3px solid var(--border-color)',
                  borderTopColor: 'var(--accent-primary)',
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite',
                }} />
                <span style={{
                  fontSize: '0.875rem',
                  color: 'var(--text-secondary)',
                  fontWeight: 500,
                }}>Loading territory data...</span>
              </div>
              <style>{`
                @keyframes spin {
                  from { transform: rotate(0deg); }
                  to { transform: rotate(360deg); }
                }
              `}</style>
            </div>
          )}

          {/* Top-left overlay stack — war-state banner (persistent while the
              scrubber is in a dead zone) with the transient hover panels
              flowing below it, so they never overlap */}
          <div style={{
            position: 'absolute',
            top: '1rem',
            left: '1rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: '0.5rem',
            zIndex: 1000,
            pointerEvents: 'none',
          }}>
          {viewMode === 'history' && historyTimestamp && (
            <WarStateBanner current={historyTimestamp} gaps={historyGapDates} onJump={handleJumpToDate} />
          )}
          {/* Guild Land Tooltip - shown when hovering over land view polygons */}
          {landView && hoveredGuildInfo && (
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '2px solid var(--border-color)',
                borderRadius: '0.5rem',
                padding: '0.75rem 1rem',
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                pointerEvents: 'none',
                minWidth: '150px',
              }}
            >
              <div style={{
                fontWeight: 'bold',
                fontSize: '1rem',
                color: 'var(--text-primary)',
                marginBottom: '0.25rem',
              }}>
                {hoveredGuildInfo.name}
              </div>
              <div style={{
                fontSize: '0.875rem',
                color: 'var(--text-secondary)',
              }}>
                Land: {formatArea(hoveredGuildInfo.area)}
              </div>
            </div>
          )}

          </div>
          <div ref={tooltipAnchorRef} style={{ position: 'fixed', top: '1rem', left: '1rem', zIndex: 1002, pointerEvents: 'none' }}>
            {hoveredTerritory && !isDragging && (
              <TerritoryHoverPanel
                name={hoveredTerritory.name}
                territory={hoveredTerritory.territory}
                verboseData={verboseData?.[hoveredTerritory.name]}
                history={viewMode === 'history'}
              />
            )}
          </div>

          <TerritorySearch names={searchableTerritories} onSelect={searchToTerritory} />

          {/* Territory Info Panel - shown when a territory is clicked */}
          <TerritoryInfoPanel
            selectedTerritory={selectedTerritory}
            onClose={() => setSelectedTerritoryName(null)}
            panelId="territory-info-panel"
            guildColors={effectiveGuildColors}
            territories={displayTerritories}
            verboseData={verboseData}
            externalsData={externalsData}
            history={viewMode === 'history'}
          />
          
          <GuildTerritoryCount territories={displayTerritories} onGuildClick={handleGuildZoom} guildColors={effectiveGuildColors} showLandView={landView} />

          {/* Zoom Controls */}
          <div style={{
            position: 'absolute',
            top: compactHistoryTools ? '3.75rem' : undefined,
            bottom: compactHistoryTools ? undefined : '1rem',
            left: '1rem',
            display: 'flex',
            flexDirection: compactHistoryTools ? 'row' : 'column',
            gap: '0.5rem',
            // Above the history panel (z-index 15): that panel is draggable and
            // wide, so it can sit over this column. The map's own chrome has to
            // stay reachable no matter where the user parks the panel.
            zIndex: 20
          }}>
            {/* Region Zoom Button */}
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setShowRegionMenu(prev => !prev)}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '0.5rem',
                  border: '2px solid var(--border-color)',
                  background: showRegionMenu ? 'var(--bg-secondary)' : 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '1.25rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-secondary)';
                  e.currentTarget.style.transform = 'scale(1.05)';
                }}
                onMouseLeave={(e) => {
                  if (!showRegionMenu) e.currentTarget.style.background = 'var(--bg-card)';
                  e.currentTarget.style.transform = 'scale(1)';
                }}
                title="Zoom to region"
              >
                <Globe size={20} strokeWidth={2} />
              </button>
              {showRegionMenu && (
                <div style={{
                  position: 'absolute',
                  left: compactHistoryTools ? 0 : 'calc(100% + 0.5rem)',
                  top: compactHistoryTools ? 'calc(100% + 0.5rem)' : '50%',
                  transform: compactHistoryTools ? undefined : 'translateY(-50%)',
                  display: 'flex',
                  gap: '0.375rem',
                }}>
                  {['Wynn', 'Gavel', 'Ocean'].map((region) => (
                    <button
                      key={region}
                      onClick={() => zoomToRegion(region)}
                      style={{
                        padding: '0.375rem 0.625rem',
                        borderRadius: '0.375rem',
                        border: '2px solid var(--border-color)',
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontSize: '0.8rem',
                        fontWeight: '600',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.2s ease',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--bg-secondary)';
                        e.currentTarget.style.transform = 'scale(1.05)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'var(--bg-card)';
                        e.currentTarget.style.transform = 'scale(1)';
                      }}
                    >
                      {region}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={resetView}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.5rem',
                border: '2px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '1.25rem',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-secondary)';
                e.currentTarget.style.transform = 'scale(1.05)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'var(--bg-card)';
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title="Reset View"
            >
              <Home size={20} strokeWidth={2} />
            </button>
            <button
              onClick={zoomIn}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.5rem',
                border: '2px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '1.25rem',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
              }}
              onMouseEnter={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.currentTarget.style.background = 'var(--bg-secondary)';
                e.currentTarget.style.transform = 'scale(1.05)';
              }}
              onMouseLeave={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.currentTarget.style.background = 'var(--bg-card)';
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title="Zoom In"
            >
              <Plus size={20} strokeWidth={2} />
            </button>
            <button
              onClick={zoomOut}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.5rem',
                border: '2px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '1.25rem',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-secondary)';
                e.currentTarget.style.transform = 'scale(1.05)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'var(--bg-card)';
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title="Zoom Out"
            >
              <Minus size={20} strokeWidth={2} />
            </button>
            
          </div>

          {/* Factions Panel - positioned above bottom-right controls.
              Mounted on first open so its chunk stays out of the initial load. */}
          {showFactions && <FactionPanel
            isOpen={showFactions}
            onClose={() => setShowFactions(false)}
            factions={factions}
            onFactionsChange={setFactions}
            availableGuilds={availableGuilds}
          />}

          {/* Chronicle Panel — alliances & events at the shown moment */}
          {showChronicle && <ChroniclePanel
            isOpen={showChronicle}
            onClose={() => setShowChronicle(false)}
            data={chronicleData}
            timestampMs={chronicleTimeMs}
            onJumpToDate={viewMode === 'history' ? handleJumpToDate : undefined}
            availableGuilds={availableGuilds}
            containerBounds={containerSize}
          />}

          {/* Conflict Finder Panel */}
          {showConflictFinder && <ConflictFinder
            isOpen={showConflictFinder}
            onClose={() => setShowConflictFinder(false)}
            exchangeStore={null}
            ensureExchangeData={ensureExchangeData}
            loadProgress={archiveProgress}
            onJumpToTime={handleConflictJump}
            onCreateFactions={(factionGuilds) => {
              const factionColors = ["#1e88e5", "#e53935", "#43a047", "#fb8c00"];
              const newFactions: Record<string, { name: string; color: string; guilds: string[] }> = {};
              factionGuilds.forEach((guilds, idx) => {
                const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + idx;
                newFactions[id] = {
                  name: `Side ${idx + 1}`,
                  color: factionColors[idx % factionColors.length],
                  guilds,
                };
              });
              setFactions(newFactions);
              setShowFactions(true);
            }}
          />}

          {/* Bottom Right Controls Container - Mode selector + Factions + Settings */}
          <div style={{
            position: 'absolute',
            bottom: '1rem',
            right: '1rem',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: '0.5rem',
            // Was 15 — the same as the history panel, which renders later and so
            // won the tie and swallowed clicks on Live/History/Factions.
            zIndex: 20,
          }}>
            {/* Mode Selector - always to the left */}
            <MapModeSelector
              mode={viewMode}
              onModeChange={handleModeChange}
              onHistoryIntent={viewMode === 'live' ? preloadHistory : undefined}
            />

            {/* Chronicle Button — community alliances & events layer */}
            <button
              data-testid="chronicle-toggle"
              data-tour="chronicle-toggle"
              onClick={() => {
                const opening = !showChronicle;
                setShowChronicle(opening);
                setShowFactions(false);
                // Layers live in history mode — opening one from live view
                // enters history (with its usual init) at the same time
                if (opening && viewMode !== 'history') handleModeChange('history');
              }}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.5rem',
                border: `2px solid ${showChronicle ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                background: showChronicle ? 'var(--accent-primary)' : 'var(--bg-card)',
                color: showChronicle ? 'var(--text-on-accent)' : 'var(--text-primary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
              }}
              onMouseEnter={(e) => {
                if (!showChronicle) {
                  e.currentTarget.style.background = 'var(--bg-secondary)';
                  e.currentTarget.style.transform = 'scale(1.05)';
                }
              }}
              onMouseLeave={(e) => {
                if (!showChronicle) {
                  e.currentTarget.style.background = 'var(--bg-card)';
                }
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title="Chronicle: alliances and events"
            >
              <BookOpen size={20} strokeWidth={2} />
            </button>

            {/* Factions Button */}
            <button
              data-tour="factions-toggle"
              onClick={() => {
                const opening = !showFactions;
                setShowFactions(opening);
                setShowChronicle(false);
                if (opening && viewMode !== 'history') handleModeChange('history');
              }}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.5rem',
                border: `2px solid ${showFactions ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                background: showFactions ? 'var(--accent-primary)' : 'var(--bg-card)',
                color: showFactions ? 'var(--text-on-accent)' : 'var(--text-primary)',
                fontSize: '1.25rem',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
              }}
              onMouseEnter={(e) => {
                if (!showFactions) {
                  e.currentTarget.style.background = 'var(--bg-secondary)';
                  e.currentTarget.style.transform = 'scale(1.05)';
                }
              }}
              onMouseLeave={(e) => {
                if (!showFactions) {
                  e.currentTarget.style.background = 'var(--bg-card)';
                }
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title="Factions"
            >
              <Flag size={20} strokeWidth={2} />
            </button>

            {/* Conflict Finder entry point removed for now — the panel code and
                its wiring (showConflictFinder, ensureExchangeData, handleConflictJump)
                are kept so it can be re-added later. */}

            {/* Settings Button or Panel */}
            {showSettings ? (
              <MapSettings
                isOpen={showSettings}
                onClose={() => setShowSettings(false)}
                viewMode={viewMode}
                showTerritories={showTerritories}
                onShowTerritoriesChange={setShowTerritories}
                showTimeOutlines={showTimeOutlines}
                onShowTimeOutlinesChange={setShowTimeOutlines}
                showLandView={showLandView}
                onShowLandViewChange={setShowLandView}
                showResourceOutlines={showResourceOutlines}
                onShowResourceOutlinesChange={setShowResourceOutlines}
                showGuildNames={showGuildNames}
                onShowGuildNamesChange={setShowGuildNames}
                showTradeRoutes={showTradeRoutes}
                onShowTradeRoutesChange={setShowTradeRoutes}
                opaqueFill={opaqueFill}
                onOpaqueFillChange={setOpaqueFill}
              />
            ) : (
              <button
                data-tour="map-settings-toggle"
                onClick={() => setShowSettings(true)}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '0.5rem',
                  border: '2px solid var(--border-color)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '1.25rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-secondary)';
                  e.currentTarget.style.transform = 'scale(1.05)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--bg-card)';
                  e.currentTarget.style.transform = 'scale(1)';
                }}
                title="Map Settings"
              >
                <Settings size={20} strokeWidth={2} />
              </button>
            )}
          </div>

        </div>

        {/* History Controls - Outside the overflow:hidden map container so tooltip isn't clipped */}
        {viewMode === 'history' && historyBounds && historyTimestamp && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              bottom: '4.5rem',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 15,
            }}
          >
            <MapHistoryControls
              earliest={isConflictFocused && conflictBounds ? conflictBounds.start : historyEarliestDate!}
              latest={isConflictFocused && conflictBounds ? conflictBounds.end : historyLatestDate!}
              current={historyTimestamp}
              onTimeChange={handleTimeChange}
              onJump={handleJumpToDate}
              isPlaying={isPlaying}
              speed={playbackSpeed}
              onPlayPause={() => setIsPlaying(prev => !prev)}
              onSpeedChange={setPlaybackSpeed}
              onStepForward={handleStepForward}
              onStepBackward={handleStepBackward}
              onJumpToStart={handleJumpToStart}
              onJumpToEnd={handleJumpToEnd}
              canStepForward={!!(historyTimestamp && historyBounds && historyTimestamp.getTime() < new Date(historyBounds.latest).getTime())}
              canStepBackward={!!(historyTimestamp && historyBounds && historyTimestamp.getTime() > new Date(historyBounds.earliest).getTime())}
              isLoading={isLoadingHistory}
              onRefresh={handleHistoryRefresh}
              containerBounds={containerSize}
              gaps={isConflictFocused && conflictBounds ? undefined : historyGapDates}
              conflictBounds={conflictBounds}
              isConflictFocused={isConflictFocused}
              onConflictFocusToggle={() => setIsConflictFocused(prev => !prev)}
              seasons={seasons}
              eventMarkers={chronicleEventMarkers}
              allianceSpans={chronicleAllianceSpans}
            />
          </div>
        )}

        {/* First-visit tour of the history view */}
        <OnboardingTour {...tour} />
      </div>
    </main>
  );
}

export default function MapPage() {
  return <MapPageContent />;
}
