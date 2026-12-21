import type { Territory } from '@/lib/utils';
import type { TerritoryVerboseData } from '@/lib/connection-calculator';

export const TERRITORY_STROKE_WIDTH = 4;
export const TERRITORY_STROKE_INSET = TERRITORY_STROKE_WIDTH / 2;
export const TERRITORY_SHADE_ALPHA = 0x40 / 255;
export const RESOURCE_SHADE_ALPHA = 0x90 / 255;
export const TERRITORY_LABEL_FONT = 'Arial Black, Arial, sans-serif';
export const TERRITORY_HIGHLIGHTS = {
  hover: { color: '#ffffff', width: 1.25, alpha: 0.1 },
  selected: { color: '#ffdc82', width: 2, alpha: 0.16 },
};

export const MAP_ICON_DIRECTORY = '/images/map/icons';
export const HQ_ICON = 'guild-headquarters';
export const HQ_ICON_HEIGHT_RATIO = 13 / 16;
const MATERIAL_ICONS = { ore: 'ore', wood: 'wood', fish: 'fish', crops: 'crop' } as const;
export const MAP_ICONS = [HQ_ICON, 'emerald', 'rainbow', 'maltic', ...Object.values(MATERIAL_ICONS)] as const;
export type MapIcon = typeof MAP_ICONS[number];

export function productionIcons(name: string, data?: TerritoryVerboseData | null): MapIcon[] {
  const resources = data?.resources;
  if (!resources) return [];
  if (Number(resources.emeralds) >= 18000) return ['emerald'];
  const materials = (Object.keys(MATERIAL_ICONS) as Array<keyof typeof MATERIAL_ICONS>)
    .filter(resource => Number(resources[resource]) > 0);
  if (name === 'Maltic Coast' && materials.includes('fish') && materials.includes('crops')) return ['maltic'];
  if (materials.length === 4) return ['rainbow'];
  return materials.flatMap(resource => {
    const icon = MATERIAL_ICONS[resource];
    return Number(resources[resource]) >= 7200 ? [icon, icon] : [icon];
  });
}

export function productionIconLayout(width: number, height: number, zoom: number, count: number) {
  const size = Math.min(27, 10 + zoom * 9) / zoom;
  const margin = 2 / zoom;
  const columns = Math.max(1, Math.floor((width - 2 * margin) / size));
  const rows = zoom >= 0.25 && width >= size + 2 * margin
    ? Math.max(0, Math.floor((height / 2 - 2 * margin) / size)) : 0;
  return { size, margin, columns, visible: Math.min(count, columns * rows) };
}

export function headquartersIconWidth(width: number, height: number, zoom: number) {
  return Math.max(0, Math.min(Math.min(32, 20 + zoom * 8) / zoom, width - 2 / zoom, (height - 2 / zoom) / HQ_ICON_HEIGHT_RATIO));
}

export const RESOURCE_COLORS = {
  emeralds: '#55ff55',
  ore: '#ffffff',
  wood: '#ffaa00',
  fish: '#55ffff',
  crops: '#ffff55',
};

export function territoryResourceColors(data: TerritoryVerboseData | null | undefined) {
  const resources = data?.resources;
  const colors: string[] = [];
  if (!resources) return colors;

  const production = (key: keyof typeof RESOURCE_COLORS) => parseInt(resources[key] || '0', 10);
  if (production('emeralds') > 9000) colors.push(RESOURCE_COLORS.emeralds);
  for (const key of ['ore', 'wood', 'crops', 'fish'] as const) {
    const amount = production(key);
    if (amount > 0) colors.push(RESOURCE_COLORS[key]);
  }
  return colors;
}

export function territoryResourceSections(colors: readonly string[], x: number, y: number, w: number, h: number) {
  const count = colors.length;
  const halfW = w / 2;
  const halfH = h / 2;
  const rectangle = (i: number, x: number, y: number, width: number, height: number) => ({
    color: colors[i], x, y, width, height,
  });
  if (!count) return [];
  if (count === 1) return [rectangle(0, x, y, w, h)];
  if (count === 2) return [rectangle(0, x, y, halfW, h), rectangle(1, x + halfW, y, halfW, h)];
  const top = [rectangle(0, x, y, halfW, halfH), rectangle(1, x + halfW, y, halfW, halfH)];
  if (count === 3) return [...top, rectangle(2, x, y + halfH, w, halfH)];
  return [...top, rectangle(2, x + halfW, y + halfH, halfW, halfH), rectangle(3, x, y + halfH, halfW, halfH)];
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function isValidHexColor(color: string | undefined): boolean {
  return !!color && HEX_COLOR_RE.test(color);
}

export function territoryGuildColor(
  { name: guildName, prefix: guildPrefix }: Territory['guild'],
  guildColors: Record<string, string>,
  fallbackColor = '#FFFFFF',
): string {
  if (!guildName || guildName === 'Unclaimed') {
    return '#808080';
  }


  const candidates = [
    guildColors[guildPrefix],
    guildColors[guildName],
    guildColors[guildPrefix?.toLowerCase()],
    guildColors[guildName.toLowerCase()]
  ];

  for (const color of candidates) {
    if (isValidHexColor(color)) {
      return color;
    }
  }

  return fallbackColor;
}

export const OUTLINE_STYLES: Record<string, { stroke: string; strokeDasharray: string; animate: boolean }> = {
  red: { stroke: "#ff0000", strokeDasharray: "12 6", animate: false },
  orange: { stroke: "#ff8c00", strokeDasharray: "12 6", animate: false },
  yellow: { stroke: "#ffff00", strokeDasharray: "12 6", animate: false },
  lime: { stroke: "#32cd32", strokeDasharray: "12 6", animate: false },
  flash: { stroke: "#ff0000", strokeDasharray: "12 6", animate: true },
};

export function outlineBucket(diffSeconds: number): string {
  if (diffSeconds < 60) return "red";
  if (diffSeconds < 300) return "orange";
  if (diffSeconds < 540) return "yellow";
  if (diffSeconds < 585) return "lime";
  if (diffSeconds < 600) return "flash";
  return "";
}

export function formatHeldDuration(acquiredMs: number, now: number): { text: string; color: string } {
  let diff = Math.floor((now - acquiredMs) / 1000);
  if (isNaN(diff) || diff < 0) return { text: "", color: "" };
  const days = Math.floor(diff / 86400);
  diff -= days * 86400;
  const hours = Math.floor(diff / 3600);
  diff -= hours * 3600;
  const minutes = Math.floor(diff / 60);
  const seconds = diff - minutes * 60;
  let text = "";
  if (days > 0) {
    text = `${days}d`;
    if (hours > 0) text += `${hours}h`;
  } else if (hours > 0) {
    text = `${hours}h`;
    if (minutes > 0) text += `${minutes}m`;
  } else if (minutes > 0) {
    text = `${minutes}m`;
    if (seconds > 0) text += `${seconds}s`;
  } else {
    text = `${seconds}s`;
  }

  let color = "#b71c1c";
  if (days >= 5) color = "#43a047";
  else if (days >= 1) color = "#fbc02d";
  else if (hours >= 1) color = "#fb8c00";
  else if (minutes >= 10) color = "#e57373";
  return { text, color };
}

// Text stroke is min(0.25*f, strokeCap); width ≈ charW*f + stroke;
// height ≈ f + 2*stroke. Both are monotonic in f, so the largest fitting f
// has a closed form split at f = 4*strokeCap (where the stroke saturates).
function maxFontForConstraints(
  maxW: number | null,
  maxH: number,
  strokeCap: number,
  charW: number,
): number {
  // Regime A: f <= 4*strokeCap, stroke = 0.25*f
  let fA = maxH / 1.5;
  if (maxW !== null) fA = Math.min(fA, maxW / (charW + 0.25));
  fA = Math.min(fA, 4 * strokeCap);
  // Regime B: f > 4*strokeCap, stroke = strokeCap
  let fB = maxH - 2 * strokeCap;
  if (maxW !== null) fB = Math.min(fB, (maxW - strokeCap) / charW);
  return Math.max(fA, fB > 4 * strokeCap ? fB : 0);
}

export function headquartersLabelLayout(width: number, height: number, zoom: number, centerY: number, timerText: string) {
  const iconWidth = headquartersIconWidth(width, height, zoom);
  const gap = 2 / zoom;
  const availableHeight = height - 4 / zoom - gap;
  const strokeCap = Math.max(1, Math.min(5 / zoom, 5 / 0.45));
  const timerFontSize = timerText ? Math.min(24 / zoom, maxFontForConstraints(
    width - 4 / zoom, availableHeight * 0.4, strokeCap, timerText.length * 0.75,
  )) : 0;
  if (timerFontSize * zoom < 6) return { iconWidth, iconY: centerY, timer: null };

  const estTimerStroke = Math.min(timerFontSize * 0.25, strokeCap);
  const timerHeight = timerFontSize + 2 * estTimerStroke;
  const fittedIconWidth = Math.min(iconWidth, (availableHeight - timerHeight) / HQ_ICON_HEIGHT_RATIO);
  return {
    iconWidth: fittedIconWidth,
    iconY: centerY - (gap + timerHeight) / 2,
    timer: {
      timerY: centerY + (fittedIconWidth * HQ_ICON_HEIGHT_RATIO + gap) / 2,
      timerFontSize,
      estTimerStroke,
    },
  };
}

export function territoryLabelMetrics(width: number, height: number, prefix: string, zoom: number) {
  const maxFontSize = 64;
  const margin = 12;
  const boxWidth = Math.abs(width) - margin * 2;
  const boxHeight = Math.abs(height) - margin * 2;


  const startFontSize = Math.max(12, maxFontSize / zoom);
  const prefixStrokeCap = Math.max(2, Math.min(8 / zoom, 8 / 0.45));
  let fontSize = startFontSize;
  // Allow text and outline to use up to 98% of box width (1% gap), but keep height at 90%
  if (prefix) {
    const chars = prefix.length;
    // widthFactor 1.2 accounts for bold, outline, and letter spacing
    const fit = maxFontForConstraints(boxWidth * 0.98, boxHeight * 0.9, prefixStrokeCap, chars * 1.2);
    fontSize = Math.min(startFontSize, Math.max(12, fit));
  }

  return { fontSize, prefixStrokeCap, margin, boxWidth, boxHeight };
}

export function heldLabelMetrics(
  metrics: ReturnType<typeof territoryLabelMetrics>,
  prefix: string,
  timerText: string,
  zoom: number,
  centerY: number,
  bottom: number,
) {
  const { fontSize, prefixStrokeCap, margin, boxWidth, boxHeight } = metrics;
  const timerStrokeCap = Math.max(1, Math.min(5 / zoom, 5 / 0.45));
  const baseSizeFromGuild = fontSize * 0.9;
  const baseSizeFromTerritory = Math.min(
    (boxWidth * 0.98) / (timerText.length * 0.65),
    boxHeight * 0.25
  );
  const startTimerSize = Math.max(8, Math.min(baseSizeFromGuild, baseSizeFromTerritory));

  const maxAllowedHeight = boxHeight * 0.9;
  const boxBottom = bottom - margin - boxHeight * 0.05;
  let timerY = centerY + fontSize + 8;

  // Timer is only constrained by height and bottom position, not width —
  // this prevents tiny timer text in wide territories.
  const heightCap = Math.min(maxAllowedHeight, 2 * (boxBottom - timerY));
  const fit = maxFontForConstraints(null, heightCap, timerStrokeCap, 0);
  let timerFontSize = Math.min(startTimerSize, Math.max(8, fit));
  let prefixFontSize = fontSize;

  // Balance check: if there's a large disparity between prefix and timer sizes, balance them
  const sizeRatio = prefixFontSize / timerFontSize;
  if (sizeRatio > 2.5) {
    const baseSize = Math.max(prefixFontSize, timerFontSize);
    const balancedPrefixSize = baseSize * 0.7;
    const balancedTimerSize = baseSize * 0.3;

    // Only apply if the balanced sizes still fit within constraints
    const newPrefixStroke = Math.min(balancedPrefixSize * 0.25, prefixStrokeCap);
    if (prefix) {
      const chars = prefix.length;
      const widthFactor = 1.2;
      const estNewPrefixWidth = chars * balancedPrefixSize * widthFactor + newPrefixStroke;
      const estNewPrefixHeight = balancedPrefixSize + newPrefixStroke * 2;

      if (estNewPrefixWidth <= boxWidth * 0.98 && estNewPrefixHeight <= boxHeight * 0.9) {
        prefixFontSize = Math.max(12, balancedPrefixSize);
        timerFontSize = Math.max(8, balancedTimerSize);
      }
    }
  }

  timerFontSize = Math.min(timerFontSize, prefixFontSize * 0.8);

  // If timer would extend past bottom, move it up
  const estTimerStroke = Math.min(timerFontSize * 0.25, timerStrokeCap);
  const estTimerHeight = timerFontSize + estTimerStroke * 2;
  if (timerY + estTimerHeight / 2 > boxBottom) {
    timerY = boxBottom - estTimerHeight / 2;
  }
  return { timerY, timerFontSize, estTimerStroke };
}
