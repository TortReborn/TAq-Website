'use client';

import { useEffect, useMemo, useRef, type PointerEvent, type RefObject } from 'react';
import 'pixi.js/unsafe-eval';
import { WebGLRenderer } from 'pixi.js';
import { useTradeRoutes } from '@/components/TradeRoutesOverlay';
import type { TerritoryVerboseData } from '@/lib/connection-calculator';
import type { Territory } from '@/lib/utils';
import type { TerritoryCluster } from '@/lib/territoryComputation';
import { guildLandAreas } from '@/lib/land-view-visuals';
import { MAP_ICONS, MAP_ICON_DIRECTORY, type MapIcon } from '@/lib/territory-visuals';
import { PixiMapScene, type MapTerritoryEntry, type OldRealmArt, type PaintPixiMap, type PixiMapView } from '@/lib/pixi-map-scene';

interface PixiMapProps {
  imageRef: RefObject<HTMLImageElement | null>;
  oldRealmImageRef: RefObject<HTMLImageElement | null>;
  oldRealm: OldRealmArt | null;
  getView: () => PixiMapView;
  onRenderer: (paint: PaintPixiMap | null) => void;
  entries: readonly MapTerritoryEntry[];
  territories: Record<string, Territory>;
  guildColors: Record<string, string>;
  verboseData: Record<string, TerritoryVerboseData> | null;
  showTerritories: boolean;
  showTimeOutlines: boolean;
  showTradeRoutes: boolean;
  showGuildNames: boolean;
  showResources: boolean;
  landView: boolean;
  landClusters: TerritoryCluster[] | null;
  historyTimestamp: number | null;
  isHistory: boolean;
  fallbackColor: string;
  opaqueFill: boolean;
  selectedName: string | null;
  onHover: (name: string, territory: Territory) => void;
  onLeave: () => void;
  onSelect: (name: string, territory: Territory) => void;
  onHoverGuild: (name: string | null, area: number) => void;
}

export default function PixiMap(props: PixiMapProps) {
  const {
    imageRef, oldRealmImageRef, oldRealm, getView, onRenderer, entries, territories, guildColors, verboseData,
    showTerritories, showTimeOutlines, showTradeRoutes, showGuildNames, showResources, landView, landClusters,
    historyTimestamp, isHistory, fallbackColor, opaqueFill, selectedName, onHover, onLeave, onSelect, onHoverGuild,
  } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PixiMapScene | null>(null);
  const paintedViewRef = useRef<PixiMapView | null>(null);
  const decodedRealmRef = useRef<HTMLImageElement | undefined>(undefined);
  const invalidateRef = useRef<(() => void) | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const pressRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const hoveredRef = useRef<MapTerritoryEntry | null>(null);
  const hoveredGuildRef = useRef<{ name: string | null; area: number }>({ name: null, area: 0 });
  const landAreas = useMemo(() => landView ? guildLandAreas(territories) : null, [landView, territories]);
  const routes = useTradeRoutes({
    territories, verboseData, timestampMs: historyTimestamp,
    enabled: showTradeRoutes && showTerritories && !landView && (!isHistory || historyTimestamp !== null),
  });
  const resourceData = showResources ? verboseData : null;
  const selectedRef = useRef(selectedName);
  const sceneState = useRef({
    entries, routes, guildColors, showTerritories, showTimeOutlines, showTradeRoutes, showGuildNames, opaqueFill,
    landView, landClusters, landAreas, territories, resourceData, productionData: verboseData, oldRealm, fallbackColor,
  });
  const handlersRef = useRef({ onHover, onLeave, onHoverGuild });

  function toWorld(x: number, y: number) {
    const host = hostRef.current;
    const view = paintedViewRef.current;
    if (!host || !view) return null;
    const rect = host.getBoundingClientRect();
    return { x: (x - rect.left - view.x) / view.zoom, y: (y - rect.top - view.y) / view.zoom };
  }

  function pick(x: number, y: number) {
    const { entries, showTerritories, landView } = sceneState.current;
    if (!showTerritories || landView) return null;
    const point = toWorld(x, y);
    if (!point) return null;
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (point.x >= entry.left && point.x <= entry.right && point.y >= entry.top && point.y <= entry.bottom) return entry;
    }
    return null;
  }

  function updateHover() {
    const point = pointerRef.current;
    const { landView, landAreas, showTerritories } = sceneState.current;
    const { onHover, onLeave, onHoverGuild } = handlersRef.current;
    const world = point && landView && showTerritories && sceneRef.current?.showLand ? toWorld(point.x, point.y) : null;
    const name = world ? sceneRef.current?.land.guildAt(world.x, world.y) ?? null : null;
    const area = name ? landAreas?.[name] ?? 0 : 0;
    if (hoveredGuildRef.current.name !== name || hoveredGuildRef.current.area !== area) {
      hoveredGuildRef.current = { name, area };
      if (sceneRef.current?.land.highlight(name)) invalidateRef.current?.();
      onHoverGuild(name, area);
    }
    const entry = point ? pick(point.x, point.y) : null;
    if (hoveredRef.current === entry) return;
    hoveredRef.current = entry;
    if (sceneRef.current?.setHovered(entry)) invalidateRef.current?.();
    if (entry) onHover(entry.name, entry.territory);
    else onLeave();
  }

  function setScene(scene: PixiMapScene, state: typeof sceneState.current) {
    scene.setTerritories(state);
    scene.showTerritories = state.showTerritories;
    scene.showTimeOutlines = state.showTimeOutlines;
    scene.showRoutes = state.showTradeRoutes;
    scene.showGuildNames = state.showGuildNames;
    scene.showLand = state.landView && state.landClusters !== null;
    if (scene.showLand && state.landClusters) scene.land.update(state.landClusters, state.territories, state.opaqueFill);
  }

  function setOldRealm(scene: PixiMapScene) {
    const art = sceneState.current.oldRealm;
    const host = hostRef.current;
    const color = art && host ? getComputedStyle(host).getPropertyValue('--bg-card').trim() : '';
    scene.setOldRealm(art, color || '#1e293b', decodedRealmRef.current);
  }

  useEffect(() => {
    handlersRef.current = { onHover, onLeave, onHoverGuild };
  }, [onHover, onLeave, onHoverGuild]);

  useEffect(() => {
    selectedRef.current = selectedName;
    sceneRef.current?.setSelectedName(selectedName);
    invalidateRef.current?.();
  }, [selectedName]);

  useEffect(() => {
    const previous = sceneState.current;
    const state = {
      entries, routes, guildColors, showTerritories, showTimeOutlines, showTradeRoutes, showGuildNames, opaqueFill,
      landView, landClusters, landAreas, territories, resourceData, productionData: verboseData, oldRealm, fallbackColor,
    };
    sceneState.current = state;
    const scene = sceneRef.current;
    if (scene) {
      setScene(scene, state);
      if (oldRealm !== previous.oldRealm) setOldRealm(scene);
      if (routes !== previous.routes) scene.setRoutes(routes);
      invalidateRef.current?.();
    }
  }, [entries, routes, guildColors, showTerritories, showTimeOutlines, showTradeRoutes, showGuildNames, opaqueFill,
    landView, landClusters, landAreas, territories, resourceData, verboseData, oldRealm, fallbackColor]);

  useEffect(() => {
    const image = oldRealmImageRef.current;
    if (!oldRealm || !image || decodedRealmRef.current) return;
    let active = true;
    image.decode().then(() => {
      if (!active) return;
      decodedRealmRef.current = image;
      if (sceneRef.current) {
        setOldRealm(sceneRef.current);
        invalidateRef.current?.();
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [oldRealm, oldRealmImageRef]);

  useEffect(() => {
    const host = hostRef.current;
    const image = imageRef.current;
    if (!host || !image) return;
    let disposed = false;
    let ready = false;
    let renderer: WebGLRenderer | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let clock: ReturnType<typeof setInterval> | null = null;
    let frame: number | null = null;
    const themeObserver = new MutationObserver(() => {
      if (!sceneRef.current || !sceneState.current.oldRealm) return;
      setOldRealm(sceneRef.current);
      invalidate();
    });

    function clear() {
      invalidateRef.current = null;
      themeObserver.disconnect();
      if (clock !== null) clearInterval(clock);
      if (frame !== null) cancelAnimationFrame(frame);
      canvas?.removeEventListener('webglcontextlost', fail);
      sceneRef.current?.destroy();
      sceneRef.current = null;
      paintedViewRef.current = null;
      renderer?.destroy({ removeView: true });
      renderer = null;
      canvas?.remove();
      canvas = null;
    }

    function fail() {
      if (disposed) return;
      host!.dataset.mapRenderer = 'svg-fallback';
      host!.style.pointerEvents = 'none';
      if (ready) {
        onRenderer(null);
        handlersRef.current.onLeave();
        handlersRef.current.onHoverGuild(null, 0);
      }
      ready = false;
      clear();
    }

    function invalidate() {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        paint(getView());
      });
    }

    const paint: PaintPixiMap = view => {
      if (!sceneRef.current) return;
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
      try {
        const flashing = sceneRef.current.paint(view, Date.now());
        paintedViewRef.current = view;
        if (ready) updateHover();
        if (flashing) invalidate();
      } catch {
        fail();
      }
    };

    async function init() {
      try {
        const fontFamily = getComputedStyle(host!).fontFamily;
        await Promise.all([image!.decode(), document.fonts.load('bold 1em GameFont').catch(() => undefined)]);
        if (disposed) return;
        canvas = document.createElement('canvas');
        const context = canvas.getContext('webgl2', {
          alpha: true, stencil: true, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true,
        });
        if (!context || context.getParameter(context.MAX_TEXTURE_SIZE) < Math.max(image!.naturalWidth, image!.naturalHeight)) {
          fail();
          return;
        }
        const { width, height } = getView();
        const instance = new WebGLRenderer();
        await instance.init({
          canvas, context, width: Math.max(1, width), height: Math.max(1, height),
          resolution: window.devicePixelRatio || 1, autoDensity: true, backgroundAlpha: 0,
          antialias: true, powerPreference: 'high-performance',
        });
        if (disposed) {
          instance.destroy({ removeView: true });
          return;
        }
        renderer = instance;
        canvas.addEventListener('webglcontextlost', fail);
        canvas.style.display = 'block';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'Wynncraft Map');
        sceneRef.current = new PixiMapScene(renderer, image!, fontFamily);
        setScene(sceneRef.current, sceneState.current);
        sceneRef.current.setSelectedName(selectedRef.current);
        setOldRealm(sceneRef.current);
        sceneRef.current.setRoutes(sceneState.current.routes);
        paint(getView());
        if (!sceneRef.current) return;

        host!.append(canvas);
        host!.style.pointerEvents = 'auto';
        host!.dataset.mapRenderer = 'pixi';
        ready = true;
        invalidateRef.current = invalidate;
        clock = setInterval(invalidate, 1000);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        onRenderer(paint);
        void loadIcons();
      } catch {
        fail();
      }
    }

    async function loadIcons() {
      const images: Partial<Record<MapIcon, HTMLImageElement>> = {};
      await Promise.allSettled(MAP_ICONS.map(async name => {
        const icon = new Image();
        icon.src = `${MAP_ICON_DIRECTORY}/${name}.png`;
        await icon.decode();
        images[name] = icon;
      }));
      if (!disposed && sceneRef.current) {
        sceneRef.current.setIconImages(images);
        invalidate();
      }
    }

    void init();
    return () => {
      disposed = true;
      if (ready) onRenderer(null);
      clear();
    };
  // The scene and interaction callbacks are read through refs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getView, imageRef, onRenderer]);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const press = pressRef.current;
    if (press?.id === event.pointerId &&
        (Math.abs(event.clientX - press.x) > 3 || Math.abs(event.clientY - press.y) > 3)) {
      press.moved = true;
    }
    if (event.pointerType === 'touch') return;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    updateHover();
  }

  return (
    <div
      ref={hostRef}
      data-map-renderer="loading"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => {
        pointerRef.current = pressRef.current = null;
        updateHover();
      }}
      onPointerDown={event => {
        pressRef.current = event.isPrimary && event.button === 0
          ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
          : null;
      }}
      onPointerCancel={() => { pressRef.current = null; }}
      onPointerUp={event => {
        const press = pressRef.current;
        pressRef.current = null;
        if (!press || press.id !== event.pointerId || press.moved ||
            Math.abs(event.clientX - press.x) > 3 || Math.abs(event.clientY - press.y) > 3) return;
        const entry = pick(event.clientX, event.clientY);
        if (entry) onSelect(entry.name, entry.territory);
      }}
    />
  );
}
