import { coordToPixel, type Territory } from '@/lib/utils';
import { getTerritoryRect, type TerritoryCluster } from '@/lib/territoryComputation';

interface ExclusionRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  clusterIndex: number;
}

// Check if a label bounding box overlaps with any rectangle belonging to another cluster
const labelOverlapsRects = (
  labelX: number,
  labelY: number,
  labelWidth: number,
  labelHeight: number,
  rects: ExclusionRect[],
  ownClusterIndex: number
): boolean => {
  const halfW = labelWidth / 2;
  const halfH = labelHeight / 2;
  const labelMinX = labelX - halfW;
  const labelMaxX = labelX + halfW;
  const labelMinY = labelY - halfH;
  const labelMaxY = labelY + halfH;

  for (const rect of rects) {
    if (rect.clusterIndex !== ownClusterIndex &&
        labelMinX < rect.maxX && labelMaxX > rect.minX &&
        labelMinY < rect.maxY && labelMaxY > rect.minY) {
      return true;
    }
  }
  return false;
};

export function createLandLabelLayout(clusters: TerritoryCluster[], territories: Record<string, Territory>) {
  const rects: ExclusionRect[] = [];
  clusters.forEach((cluster, clusterIndex) => {
    for (const rect of cluster.rectangles) {
      rects.push({ minX: rect.minX, maxX: rect.maxX, minY: rect.minY, maxY: rect.maxY, clusterIndex });
    }
  });

  return (zoom: number) => {
    const charWidthFactor = 0.65;
    const heightFactor = 1.2;
    const padding = 8;

    // Helper function to get the center of a territory by name
    const getTerritoryCenter = (name: string): { x: number; y: number; width: number; height: number } | null => {
      const territory = territories[name];
      if (!territory?.location) return null;
      const start = coordToPixel(territory.location.start);
      const end = coordToPixel(territory.location.end);
      const minX = Math.min(start[0], end[0]);
      const maxX = Math.max(start[0], end[0]);
      const minY = Math.min(start[1], end[1]);
      const maxY = Math.max(start[1], end[1]);
      return {
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        width: maxX - minX,
        height: maxY - minY
      };
    };

    // First pass: calculate font sizes and actual label dimensions
    const clustersWithFonts = clusters.map((cluster, index) => {
      const { boundingBox, labelPosition, labelMaxWidth, labelMaxHeight, guildPrefix, guildColor, unionPath, guildName, territoryNames } = cluster;

      // Calculate font size to fit within the inscribed rectangle
      const boxWidth = boundingBox.maxX - boundingBox.minX;
      let fontSize = Math.max(12, Math.min(64, boxWidth / 4) / zoom);

      // Constrain text to fit within the available label area
      if (guildPrefix && labelMaxWidth > 0 && labelMaxHeight > 0) {
        const chars = guildPrefix.length;
        const availableWidth = labelMaxWidth - padding * 2;
        const availableHeight = labelMaxHeight - padding * 2;

        const maxFontByWidth = availableWidth / (chars * charWidthFactor);
        const maxFontByHeight = availableHeight / heightFactor;
        const maxFontSize = Math.min(maxFontByWidth, maxFontByHeight);
        fontSize = Math.min(fontSize, maxFontSize);
      }

      fontSize = Math.max(8, fontSize);

      // Calculate actual label dimensions based on computed font size
      const chars = guildPrefix?.length || 3;
      const actualLabelWidth = chars * fontSize * charWidthFactor + padding * 2;
      const actualLabelHeight = fontSize * heightFactor + padding * 2;

      return {
        index,
        guildName,
        guildColor,
        guildPrefix,
        unionPath,
        labelPosition,
        fontSize,
        actualLabelWidth,
        actualLabelHeight,
        territoryNames,
      };
    });

    // Second pass: check for overlaps and adjust label positions
    return clustersWithFonts.map((cluster) => {
      const { index, guildName, guildColor, guildPrefix, unionPath, labelPosition, fontSize, actualLabelWidth, actualLabelHeight, territoryNames } = cluster;

      let finalLabelPosition = labelPosition;

      // Check if the label overlaps with any other cluster's territory
      if (labelOverlapsRects(labelPosition[0], labelPosition[1], actualLabelWidth, actualLabelHeight, rects, index)) {
        // Try to find a territory in this cluster where the label doesn't overlap
        let bestFallback: { x: number; y: number; dist: number } | null = null;

        for (const terrName of territoryNames) {
          const terrCenter = getTerritoryCenter(terrName);
          if (!terrCenter) continue;

          // Check if this territory center would cause an overlap
          if (!labelOverlapsRects(terrCenter.x, terrCenter.y, actualLabelWidth, actualLabelHeight, rects, index)) {
            const dist = Math.sqrt(
              Math.pow(terrCenter.x - labelPosition[0], 2) +
              Math.pow(terrCenter.y - labelPosition[1], 2)
            );
            if (!bestFallback || dist < bestFallback.dist) {
              bestFallback = { x: terrCenter.x, y: terrCenter.y, dist };
            }
          }
        }

        if (bestFallback) {
          finalLabelPosition = [bestFallback.x, bestFallback.y];
        }
      }

      const strokeWidth = Math.min(fontSize * 0.15, 4);

      return {
        key: `cluster-${guildName}-${index}`,
        guildName,
        guildColor,
        guildPrefix,
        unionPath,
        labelPosition: finalLabelPosition,
        fontSize,
        strokeWidth,
      };
    });
  };
}

export function guildLandAreas(territories: Record<string, Territory>) {
  const areas: Record<string, number> = Object.create(null);
  for (const territory of Object.values(territories)) {
    const name = territory.guild?.name;
    if (!name || name === 'Unclaimed') continue;
    const rect = territory.location ? getTerritoryRect(territory) : null;
    areas[name] = (areas[name] ?? 0) + (rect ? (rect.maxX - rect.minX) * (rect.maxY - rect.minY) : 0);
  }
  return areas;
}

function signedArea(contour: number[]) {
  let area = 0;
  for (let i = 0, prev = contour.length - 2; i < contour.length; prev = i, i += 2) {
    area += contour[prev] * contour[i + 1] - contour[i] * contour[prev + 1];
  }
  return area / 2;
}

function contains(contour: number[], x: number, y: number) {
  let inside = false;
  for (let i = 0, prev = contour.length - 2; i < contour.length; prev = i, i += 2) {
    const y1 = contour[i + 1];
    const y2 = contour[prev + 1];
    if ((y1 > y) !== (y2 > y) && x < contour[i] + (contour[prev] - contour[i]) * (y - y1) / (y2 - y1)) {
      inside = !inside;
    }
  }
  return inside;
}

export function landPolygons(contours: number[][]) {
  const polygons: { outer: number[]; holes: number[][]; area: number }[] = [];
  const holes: number[][] = [];
  for (const contour of contours) {
    const area = signedArea(contour);
    if (area > 0) polygons.push({ outer: contour, holes: [], area });
    else if (area < 0) holes.push(contour);
  }

  for (const hole of holes) {
    let owner: typeof polygons[number] | undefined;
    for (const polygon of polygons) {
      if ((!owner || polygon.area < owner.area) && contains(polygon.outer, hole[0], hole[1])) owner = polygon;
    }
    owner?.holes.push(hole);
  }
  return polygons;
}
