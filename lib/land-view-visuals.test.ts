import { describe, expect, it } from 'vitest';
import { computeRectilinearUnionPath } from '@/lib/territoryComputation';
import { landPolygons } from '@/lib/land-view-visuals';

describe('Land View geometry', () => {
  it('keeps enemy territories as separate holes in the GPU guild shape', () => {
    const { contours } = computeRectilinearUnionPath(
      [{ minX: 0, minY: 0, maxX: 100, maxY: 100 }],
      [50, 50], 20, 10,
      [
        { minX: 10, minY: 20, maxX: 30, maxY: 40 },
        { minX: 60, minY: 60, maxX: 80, maxY: 80 },
      ],
    );
    const polygons = landPolygons(contours);

    expect(polygons).toHaveLength(1);
    expect(polygons[0].area).toBe(106 * 106);
    expect(polygons[0].holes).toHaveLength(2);
    const holeStarts = polygons[0].holes.map(hole => Math.min(...hole.filter((_, i) => i % 2 === 0)));
    expect(holeStarts).toEqual([10, 60]);
  });
});
