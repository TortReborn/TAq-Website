"use client";

import React, { useMemo, useSyncExternalStore } from "react";
import { Territory, coordToPixel } from "@/lib/utils";
import { TerritoryVerboseData } from "@/lib/connection-calculator";
import {
  TERRITORY_STROKE_WIDTH as STROKE_WIDTH, TERRITORY_STROKE_INSET as STROKE_INSET,
  TERRITORY_LABEL_FONT, OUTLINE_STYLES, outlineBucket, formatHeldDuration, territoryGuildColor,
  territoryLabelMetrics, heldLabelMetrics, territoryResources, territoryResourceSections, RESOURCE_SHADE_ALPHA,
  headquartersIconWidth, productionIcons, productionIconLayout, HQ_ICON, MAP_ICON_DIRECTORY, TERRITORY_HIGHLIGHTS,
} from "@/lib/territory-visuals";

interface TerritoryOverlayProps {
  name: string;
  territory: Territory;
  scale?: number;
  isDragging?: boolean;
  selected?: boolean;
  hovered?: boolean;
  onClick?: (name: string, territory: Territory) => void;
  onMouseEnter?: (name: string, territory: Territory) => void;
  onMouseLeave?: () => void;
  guildColors: Record<string, string>;
  showTimeOutlines?: boolean;
  showResourceOutlines?: boolean;
  showGuildNames?: boolean;
  verboseData?: TerritoryVerboseData | null;
  opaqueFill?: boolean;
  fallbackColor?: string;
}

// ---------------------------------------------------------------------------
// Shared 1 Hz clock. All overlays subscribe to a single interval; each
// component re-renders only when its derived time snapshot string changes
// (useSyncExternalStore compares snapshots with Object.is).
// ---------------------------------------------------------------------------
const clockListeners = new Set<() => void>();
let clockNow = Date.now();
let clockInterval: ReturnType<typeof setInterval> | null = null;

function subscribeClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (!clockInterval) {
    clockNow = Date.now();
    clockInterval = setInterval(() => {
      clockNow = Date.now();
      clockListeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockInterval) {
      clearInterval(clockInterval);
      clockInterval = null;
    }
  };
}

// Derived per-territory time state, encoded as a string so unchanged values
// skip re-rendering. Format: "outlineBucket|timerText|timerColor".
function computeTimeSnapshot(
  acquiredMs: number,
  needOutline: boolean,
  needTimer: boolean,
): string {
  if (!Number.isFinite(acquiredMs) || (!needOutline && !needTimer)) return "||";
  let bucket = "";
  if (needOutline) {
    const diffSeconds = Math.floor((clockNow - acquiredMs) / 1000);
    if (!isNaN(diffSeconds) && diffSeconds >= 0) bucket = outlineBucket(diffSeconds);
  }
  let timerText = "";
  let timerColor = "";
  if (needTimer) {
    const t = formatHeldDuration(acquiredMs, clockNow);
    timerText = t.text;
    timerColor = t.color;
  }
  return `${bucket}|${timerText}|${timerColor}`;
}

const EMPTY_SNAPSHOT = "||";
const getServerTimeSnapshot = () => EMPTY_SNAPSHOT;
const subscribeStaticTerritory = () => () => {};

function TerritoryOverlay({
  name,
  territory,
  scale = 1,
  isDragging = false,
  selected = false,
  hovered = false,
  onClick,
  onMouseEnter,
  onMouseLeave,
  guildColors,
  showTimeOutlines = true,
  showResourceOutlines = false,
  showGuildNames = true,
  verboseData,
  opaqueFill = false,
  fallbackColor = '#FFFFFF',
}: TerritoryOverlayProps) {
  // Use scale prop for zoom, define at top
  const zoom = scale;
  // Local drag detection
  const dragState = React.useRef({ down: false, moved: false, startX: 0, startY: 0 });

  // Get guild color from props, with fallback to white (gray for unclaimed)
  const guildColor = useMemo(
    () => territoryGuildColor(territory.guild, guildColors, fallbackColor),
    [territory.guild, guildColors, fallbackColor],
  );

  const { colors: resourceColors } = useMemo(() => territoryResources(verboseData), [verboseData]);

  const startX = territory.location.start[0];
  const startY = territory.location.start[1];
  const endX = territory.location.end[0];
  const endY = territory.location.end[1];

  // Corner pixel geometry — keyed on primitive coordinates so the memo holds
  // across renders even when the territory object identity changes.
  const geometry = useMemo(() => {
    const start = coordToPixel([startX, startY]);
    const end = coordToPixel([endX, endY]);
    // Rectangle: topLeft, topRight, bottomRight, bottomLeft
    // Inset corners so stroke stays within territory bounds (doesn't overlap neighbors)
    const topLeft = [Math.min(start[0], end[0]) + STROKE_INSET, Math.min(start[1], end[1]) + STROKE_INSET];
    const topRight = [Math.max(start[0], end[0]) - STROKE_INSET, Math.min(start[1], end[1]) + STROKE_INSET];
    const bottomRight = [Math.max(start[0], end[0]) - STROKE_INSET, Math.max(start[1], end[1]) - STROKE_INSET];
    const bottomLeft = [Math.min(start[0], end[0]) + STROKE_INSET, Math.max(start[1], end[1]) - STROKE_INSET];
    const points = [topLeft, topRight, bottomRight, bottomLeft].map(p => p.join(",")).join(" ");
    return { topLeft, topRight, bottomRight, bottomLeft, points };
  }, [startX, startY, endX, endY]);

  const { topLeft, bottomRight, points } = geometry;
  const width = bottomRight[0] - topLeft[0];
  const height = bottomRight[1] - topLeft[1];
  const icons = useMemo(() => productionIcons(name, verboseData), [name, verboseData]);
  const iconLayout = productionIconLayout(width, height, zoom, icons.length);
  const hqWidth = territory.hq ? headquartersIconWidth(width, height, zoom) : 0;
  const highlight = selected ? TERRITORY_HIGHLIGHTS.selected : hovered ? TERRITORY_HIGHLIGHTS.hover : null;

  const resourceFillData = useMemo(() => showResourceOutlines
    ? territoryResourceSections(resourceColors, topLeft[0], topLeft[1], bottomRight[0] - topLeft[0], bottomRight[1] - topLeft[1])
    : [], [showResourceOutlines, resourceColors, topLeft, bottomRight]);

  // Shared-clock time state: outline bucket + held-duration text/color.
  // Only re-renders this overlay when the derived snapshot string changes.
  const acquiredMs = Date.parse(territory.acquired);
  const needTimer = showGuildNames && !territory.hq && !!territory.guild.prefix && zoom >= 0.3 && Number.isFinite(acquiredMs);
  const needOutline = showTimeOutlines && Date.now() - acquiredMs < 600_000;
  const timeSnapshot = useSyncExternalStore(
    needTimer || needOutline ? subscribeClock : subscribeStaticTerritory,
    () => computeTimeSnapshot(acquiredMs, needOutline, needTimer),
    getServerTimeSnapshot,
  );
  const firstSep = timeSnapshot.indexOf("|");
  const lastSep = timeSnapshot.lastIndexOf("|");
  const timeOutline = OUTLINE_STYLES[timeSnapshot.slice(0, firstSep)] ?? null;
  const timerText = timeSnapshot.slice(firstSep + 1, lastSep);
  const timerColor = timeSnapshot.slice(lastSep + 1);

  // SVG overlay positioned absolutely over the map
  // Dynamically size the guild tag so it fits inside the territory box
  const labelMetrics = territoryLabelMetrics(
    bottomRight[0] - topLeft[0], bottomRight[1] - topLeft[1], territory.guild.prefix, zoom,
  );
  const { fontSize, prefixStrokeCap } = labelMetrics;

  return (
    <g data-territory-name={name} data-highlight={selected ? "selected" : hovered ? "hover" : undefined}>
      <polygon
        points={points}
        fill={guildColor + (opaqueFill ? "FF" : "40")}
        stroke={guildColor}
        strokeWidth={STROKE_WIDTH}
        style={{ pointerEvents: "auto", cursor: isDragging ? "grabbing" : "grab" }}
        onPointerDown={e => {
          dragState.current.down = true;
          dragState.current.moved = false;
          dragState.current.startX = e.clientX;
          dragState.current.startY = e.clientY;
        }}
        onPointerMove={e => {
          if (dragState.current.down) {
            const dx = e.clientX - dragState.current.startX;
            const dy = e.clientY - dragState.current.startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
              dragState.current.moved = true;
            }
          }
        }}
        onPointerUp={() => {
          dragState.current.down = false;
        }}
        onClick={() => {
          // Only trigger onClick if not dragging and if pointer didn't move
          if (isDragging || dragState.current.moved) return;
          onClick?.(name, territory);
        }}
        onMouseEnter={() => onMouseEnter?.(name, territory)}
        onMouseLeave={onMouseLeave}
      />
      {/* Time-based dashed outline */}
      {timeOutline && (
        <polygon
          points={points}
          fill="none"
          stroke={timeOutline.animate ? undefined : timeOutline.stroke}
          strokeWidth={STROKE_WIDTH}
          strokeDasharray={timeOutline.strokeDasharray}
          style={{ pointerEvents: "none" }}
        >
          {timeOutline.animate && (
            <animate
              attributeName="stroke"
              values="#ff0000;#ffffff;#ff0000"
              dur="0.5s"
              repeatCount="indefinite"
            />
          )}
        </polygon>
      )}
      {/* Resource fill sections */}
      {resourceFillData.map((section, index) => (
        <rect
          key={`resource-${index}`}
          x={section.x}
          y={section.y}
          width={section.width}
          height={section.height}
          fill={section.color}
          fillOpacity={RESOURCE_SHADE_ALPHA}
          stroke="none"
          style={{ pointerEvents: "none" }}
        />
      ))}
      {highlight && (
        <polygon points={points} fill={highlight.color} fillOpacity={highlight.alpha} stroke={highlight.color}
          strokeWidth={highlight.width} vectorEffect="non-scaling-stroke" pointerEvents="none" />
      )}
      {icons.slice(0, iconLayout.visible).map((icon, index) => (
        <image key={index} data-production-icon={icon} href={`${MAP_ICON_DIRECTORY}/${icon}.png`}
          x={topLeft[0] + iconLayout.margin + index % iconLayout.columns * iconLayout.size}
          y={topLeft[1] + iconLayout.margin + Math.floor(index / iconLayout.columns) * iconLayout.size}
          width={iconLayout.size} height={iconLayout.size} pointerEvents="none" style={{ imageRendering: 'pixelated' }} />
      ))}
      {showGuildNames && !territory.hq && territory.guild.prefix && (
        <>
          <text
            strokeLinejoin="round"
            x={(topLeft[0] + bottomRight[0]) / 2}
            y={(topLeft[1] + bottomRight[1]) / 2}
            textAnchor="middle"
            alignmentBaseline="middle"
            fontSize={fontSize}
            fontWeight="bold"
            fill="#fff"
            pointerEvents="none"
            stroke="#000"
            strokeWidth={Math.min(fontSize * 0.25, prefixStrokeCap)}
            style={{
              fontFamily: TERRITORY_LABEL_FONT,
              letterSpacing: '2px',
              paintOrder: 'stroke fill',
              textRendering: 'geometricPrecision',
              shapeRendering: 'geometricPrecision',
            }}
          >
            {territory.guild.prefix}
          </text>
          {/* Held duration below prefix if zoom >= 0.3 (strictly, so 0.3 and above only) */}
          {needTimer && timerText && (() => {
            const { timerY, timerFontSize, estTimerStroke } = heldLabelMetrics(
              labelMetrics, territory.guild.prefix, timerText, zoom, (topLeft[1] + bottomRight[1]) / 2, bottomRight[1],
            );
            return (
              <text
                x={(topLeft[0] + bottomRight[0]) / 2}
                y={timerY}
                textAnchor="middle"
                alignmentBaseline="middle"
                fontSize={timerFontSize}
                fontWeight="bold"
                fill={timerColor}
                pointerEvents="none"
                stroke="#000"
                strokeWidth={estTimerStroke}
                style={{
                  fontFamily: TERRITORY_LABEL_FONT,
                  letterSpacing: '1px',
                  paintOrder: 'stroke fill',
                  textRendering: 'geometricPrecision',
                  shapeRendering: 'geometricPrecision',
                }}
              >
                {timerText}
              </text>
            );
          })()}
        </>
      )}
      {hqWidth * zoom >= 5 && (
        <image data-hq-icon href={`${MAP_ICON_DIRECTORY}/${HQ_ICON}.png`}
          x={topLeft[0] + (width - hqWidth) / 2}
          y={topLeft[1] + (height - hqWidth * 13 / 16) / 2}
          width={hqWidth} height={hqWidth * 13 / 16} pointerEvents="none" style={{ imageRendering: 'pixelated' }} />
      )}
    </g>
  );
}

// Memoized: with stable props from the parent, overlays skip re-rendering
// during panning/hover entirely; zoom still re-renders (font sizes depend on it).
export default React.memo(TerritoryOverlay);
