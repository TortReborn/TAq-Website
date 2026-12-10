import { Container, Graphics, type BitmapText } from 'pixi.js';
import { createLandLabelLayout, landPolygons } from '@/lib/land-view-visuals';
import { STROKE_WIDTH, type TerritoryCluster } from '@/lib/territoryComputation';
import { TERRITORY_SHADE_ALPHA } from '@/lib/territory-visuals';
import type { Territory } from '@/lib/utils';

export class PixiLandLayer extends Container {
  private clusters: TerritoryCluster[] | null = null;
  private land: { cluster: TerritoryCluster; shapes: Graphics; label: BitmapText }[] = [];
  private borders = new Graphics();
  private layout: ReturnType<typeof createLandLabelLayout> | null = null;
  private hovered: string | null = null;
  private opaque = false;
  private labelZoom = 0;
  private lastZoom = 0;
  private lastZoomChange = 0;

  constructor(private createLabel: (text: string) => BitmapText, private labelSize: number) {
    super({ eventMode: 'none' });
    this.visible = false;
  }

  update(clusters: TerritoryCluster[], territories: Record<string, Territory>, opaque: boolean) {
    if (this.clusters === clusters && this.opaque === opaque) return;
    this.clusters = clusters;
    this.opaque = opaque;
    this.layout = createLandLabelLayout(clusters, territories);
    this.labelZoom = 0;
    this.removeChildren().forEach(child => {
      if (child !== this.borders) child.destroy({ children: true });
    });
    this.land = clusters.map(cluster => {
      const shapes = new Graphics();
      for (const { outer, holes } of landPolygons(cluster.unionContours)) {
        shapes.poly(outer, true).fill({ color: cluster.guildColor, alpha: opaque ? 1 : TERRITORY_SHADE_ALPHA });
        if (holes.length) {
          for (const hole of holes) shapes.poly(hole, true);
          shapes.cut();
        }
      }
      for (const contour of cluster.unionContours) {
        shapes.poly(contour, true).stroke({ color: cluster.guildColor, width: STROKE_WIDTH });
      }
      const label = this.createLabel(cluster.guildPrefix);
      this.addChild(shapes, label);
      return { cluster, shapes, label };
    });
    this.addChild(this.borders);
    this.drawHighlight();
  }

  guildAt(x: number, y: number) {
    const point = { x, y };
    for (let i = this.land.length - 1; i >= 0; i--) {
      const { cluster, shapes } = this.land[i];
      if (shapes.context.containsPoint(point)) return cluster.guildName;
    }
    return null;
  }

  highlight(guild: string | null) {
    if (this.hovered === guild) return false;
    this.hovered = guild;
    this.drawHighlight();
    return true;
  }

  private drawHighlight() {
    this.borders.clear();
    if (!this.hovered) return;
    for (const { cluster } of this.land) {
      if (cluster.guildName !== this.hovered) continue;
      for (const contour of cluster.unionContours) {
        this.borders.poly(contour, true).stroke({ color: '#FFD700', width: STROKE_WIDTH + 2 });
      }
    }
  }

  updateLabels(zoom: number, now: number) {
    if (!this.layout) return false;
    if (zoom !== this.lastZoom) {
      this.lastZoom = zoom;
      this.lastZoomChange = now;
    }
    if (this.labelZoom === zoom) return false;
    if (Math.abs(zoom / this.labelZoom - 1) >= 0.12 || now - this.lastZoomChange >= 120) {
      this.labelZoom = zoom;
      this.layout(zoom).forEach(({ labelPosition, fontSize }, index) => {
        const { label } = this.land[index];
        label.position.set(...labelPosition);
        label.scale.set(fontSize / this.labelSize);
      });
    }
    return this.labelZoom !== zoom;
  }
}
