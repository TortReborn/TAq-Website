import { BitmapFont, BitmapText, Container, Graphics, ImageSource, Sprite, Texture, type WebGLRenderer } from 'pixi.js';
import type { Territory } from '@/lib/utils';
import type { TerritoryVerboseData } from '@/lib/connection-calculator';
import { PixiLandLayer } from '@/lib/pixi-land-layer';
import {
  formatHeldDuration, heldLabelMetrics, outlineBucket, OUTLINE_STYLES,
  RESOURCE_SHADE_ALPHA, TERRITORY_SHADE_ALPHA, TERRITORY_STROKE_INSET, TERRITORY_STROKE_WIDTH,
  territoryGuildColor, territoryLabelMetrics, territoryResourceColors, territoryResourceSections,
  headquartersLabelLayout, productionIcons, productionIconLayout, TERRITORY_HIGHLIGHTS, HQ_ICON, HQ_ICON_HEIGHT_RATIO, type MapIcon,
} from '@/lib/territory-visuals';

export interface MapTerritoryEntry {
  name: string;
  territory: Territory;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PixiMapView {
  x: number;
  y: number;
  zoom: number;
  width: number;
  height: number;
}

export type PaintPixiMap = (view: PixiMapView) => void;

interface MapArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OldRealmArt {
  cover: MapArea;
  art: MapArea;
}

interface TerritoryLayers {
  entries: readonly MapTerritoryEntry[];
  guildColors: Record<string, string>;
  opaqueFill: boolean;
  fallbackColor: string;
  resourceData: Record<string, TerritoryVerboseData> | null;
  productionData: Record<string, TerritoryVerboseData> | null;
}

interface TerritoryLabels {
  entry: MapTerritoryEntry;
  group: Container;
  prefix: BitmapText | null;
  timer: BitmapText | null;
  hq: Sprite | null;
  production: Sprite[];
  iconData: TerritoryVerboseData | null | undefined;
  acquired: number;
  insetLeft: number;
  insetTop: number;
  insetRight: number;
  insetBottom: number;
  width: number;
  height: number;
  centerY: number;
  lastTextTime: number;
  lastLayoutZoom: number;
  outline: Graphics | null;
  outlineColor: string;
  color: string;
}

const FONT_SIZE = 80;
let fontId = 0;
const LABEL_STYLE = {
  fontSize: FONT_SIZE,
  fontWeight: 'bold',
  fill: '#ffffff',
  stroke: { color: '#000000', width: 16, join: 'round' },
  letterSpacing: 2,
} as const;

function makeLabel(text: string, fontFamily: string, tint = '#ffffff'): BitmapText {
  const label = new BitmapText({ text, anchor: 0.5, style: { fontFamily, fontSize: FONT_SIZE } });
  label.tint = tint;
  return label;
}

function makeTerritoryLabels(entry: MapTerritoryEntry, fontName: string): TerritoryLabels {
  const group = new Container({ eventMode: 'none' });
  const insetLeft = entry.left + TERRITORY_STROKE_INSET;
  const insetTop = entry.top + TERRITORY_STROKE_INSET;
  const insetRight = entry.right - TERRITORY_STROKE_INSET;
  const insetBottom = entry.bottom - TERRITORY_STROKE_INSET;
  const centerX = (insetLeft + insetRight) / 2;
  const centerY = (insetTop + insetBottom) / 2;
  const prefix = !entry.territory.hq && entry.territory.guild.prefix ? makeLabel(entry.territory.guild.prefix, fontName) : null;
  const acquired = Date.parse(entry.territory.acquired);
  const timer = entry.territory.hq || prefix ? makeLabel('', fontName) : null;
  if (prefix) {
    prefix.position.set(centerX, centerY);
    group.addChild(prefix);
  }
  if (timer) {
    timer.position.x = centerX;
    timer.visible = false;
    group.addChild(timer);
  }

  return {
    entry, group, prefix, timer, hq: null, production: [], iconData: null, acquired, insetLeft, insetTop, insetRight, insetBottom,
    width: insetRight - insetLeft, height: insetBottom - insetTop, centerY,
    lastTextTime: -1, lastLayoutZoom: 0, outline: null, outlineColor: '', color: '',
  };
}

function dashedSide(graphics: Graphics, x: number, y: number, dx: number, dy: number, offset: number) {
  const length = Math.abs(dx) + Math.abs(dy);
  if (length === 0) return offset;
  for (let start = -(offset % 18); start < length; start += 18) {
    const from = Math.max(0, start);
    const to = Math.min(length, start + 12);
    if (to <= from) continue;
    graphics.moveTo(x + dx * from / length, y + dy * from / length)
      .lineTo(x + dx * to / length, y + dy * to / length);
  }
  return offset + length;
}

function updateOutline(label: TerritoryLabels, layer: Container, now: number, show: boolean) {
  const seconds = Math.floor((now - label.acquired) / 1000);
  const style = show && seconds >= 0 ? OUTLINE_STYLES[outlineBucket(seconds)] : undefined;
  if (!style) {
    if (label.outline) label.outline.visible = false;
    return false;
  }
  if (!label.outline) {
    label.outline = new Graphics();
    layer.addChild(label.outline);
  }
  label.outline.visible = true;
  if (label.outlineColor !== style.stroke) {
    label.outlineColor = style.stroke;
    const { outline, insetLeft, insetTop, insetRight, insetBottom, width, height } = label;
    outline.clear();
    let offset = dashedSide(outline, insetLeft, insetTop, width, 0, 0);
    offset = dashedSide(outline, insetRight, insetTop, 0, height, offset);
    offset = dashedSide(outline, insetRight, insetBottom, -width, 0, offset);
    dashedSide(outline, insetLeft, insetBottom, 0, -height, offset);
    outline.stroke({ color: '#ffffff', width: TERRITORY_STROKE_WIDTH });
  }
  const flash = style.animate ? Math.round((1 - Math.abs((now % 500) / 250 - 1)) * 255) : 0;
  label.outline.tint = style.animate ? 0xff0000 | (flash << 8) | flash : style.stroke;
  return style.animate;
}

function updateLabels(label: TerritoryLabels, zoom: number, now: number, showNames: boolean) {
  const { entry, prefix, timer, hq, production, width, height, centerY, insetLeft, insetTop, insetBottom } = label;
  const hasTimer = !!timer && showNames && Number.isFinite(label.acquired) && zoom >= 0.3;
  if (prefix) prefix.visible = showNames;
  const nowSeconds = Math.floor(now / 1000);
  if (hasTimer && nowSeconds !== label.lastTextTime) {
    label.lastTextTime = nowSeconds;
    const { text, color } = formatHeldDuration(label.acquired, now);
    if (timer.text.length !== text.length) label.lastLayoutZoom = 0;
    timer.text = text;
    timer.tint = color || '#ffffff';
  } else if (timer?.text && !hasTimer) {
    timer.text = '';
    label.lastTextTime = -1;
    label.lastLayoutZoom = 0;
  }
  if (label.lastLayoutZoom === zoom) return;
  label.lastLayoutZoom = zoom;
  const metrics = territoryLabelMetrics(width, height, entry.territory.guild.prefix, zoom);
  prefix?.scale.set(metrics.fontSize / FONT_SIZE);
  const icons = productionIconLayout(width, height, zoom, production.length);
  production.forEach((sprite, index) => {
    sprite.visible = index < icons.visible;
    if (!sprite.visible) return;
    sprite.position.set(insetLeft + icons.margin + (index % icons.columns) * icons.size,
      insetTop + icons.margin + Math.floor(index / icons.columns) * icons.size);
    sprite.setSize(icons.size, icons.size);
  });
  const timerText = timer?.text ?? '';
  const headquarters = entry.territory.hq ? headquartersLabelLayout(width, height, zoom, centerY, timerText) : null;
  if (timer) {
    const layout = headquarters ? headquarters.timer : timerText
      ? heldLabelMetrics(metrics, entry.territory.guild.prefix, timerText, zoom, centerY, insetBottom) : null;
    timer.visible = !!layout;
    if (layout) {
      timer.position.y = layout.timerY;
      timer.scale.set(layout.timerFontSize / FONT_SIZE);
    }
  }
  if (hq && headquarters) {
    const size = headquarters.iconWidth;
    hq.visible = size * zoom >= 5;
    hq.position.set(insetLeft + width / 2, headquarters.iconY);
    hq.setSize(size, size * HQ_ICON_HEIGHT_RATIO);
  }
}

export class PixiMapScene {
  private stage = new Container({ eventMode: 'none' });
  private world = new Container({ eventMode: 'none', isRenderGroup: true });
  private terrain: Texture;
  private oldRealm = new Container({ eventMode: 'none' });
  private oldRealmCover = new Graphics();
  private oldRealmTexture: Texture | null = null;
  private oldRealmColor = '';
  private routes = new Graphics();
  private shapes = new Graphics();
  private outlines = new Container({ eventMode: 'none' });
  private resources = new Graphics();
  private highlights = new Graphics();
  private iconTextures: Partial<Record<MapIcon, Texture>> = {};
  private hovered: MapTerritoryEntry | null = null;
  private selectedName: string | null = null;
  private selected: MapTerritoryEntry | null = null;
  private highlightZoom = 0;
  private labels = new Container({ eventMode: 'none' });
  private territoryLabels: TerritoryLabels[] = [];
  private territoryLayers: TerritoryLayers | null = null;
  private routeData: readonly { from: [number, number]; to: [number, number] }[] = [];
  private fontName = 'TAqMapLabels' + ++fontId;
  private landFontName: string | null = null;
  readonly land = new PixiLandLayer(text => this.makeLandLabel(text), FONT_SIZE);
  showTerritories = true;
  showTimeOutlines = true;
  showRoutes = true;
  showGuildNames = true;
  showLand = false;

  constructor(private renderer: WebGLRenderer, image: HTMLImageElement, private fontFamily: string) {
    BitmapFont.install({
      name: this.fontName, style: { ...LABEL_STYLE, fontFamily }, chars: ' 0123456789dhms★',
      resolution: Math.min(2, renderer.resolution),
    });
    this.terrain = new Texture({ source: new ImageSource({ resource: image, scaleMode: 'nearest' }) });
    this.oldRealm.visible = false;
    this.oldRealm.addChild(this.oldRealmCover);
    this.world.addChild(new Sprite(this.terrain), this.oldRealm, this.routes, this.shapes, this.outlines, this.resources, this.highlights, this.labels, this.land);
    this.stage.addChild(this.world);
  }

  private makeLandLabel(text: string) {
    if (!this.landFontName) {
      this.landFontName = this.fontName + 'Land';
      BitmapFont.install({
        name: this.landFontName,
        style: { ...LABEL_STYLE, fontFamily: this.fontFamily, stroke: { ...LABEL_STYLE.stroke, width: 4 } },
        resolution: Math.min(2, this.renderer.resolution),
      });
    }
    return makeLabel(text, this.landFontName);
  }

  setTerritories(layers: TerritoryLayers) {
    const previous = this.territoryLayers;
    let geometryChanged = false;
    let redrawShapes = previous?.opaqueFill !== layers.opaqueFill;
    if (previous?.entries !== layers.entries) {
      const byName = new Map(this.territoryLabels.map(label => [label.entry.name, label]));
      const next = layers.entries.map((entry, index) => {
        const label = byName.get(entry.name);
        if (label) {
          const old = label.entry;
          if (old.left === entry.left && old.right === entry.right && old.top === entry.top && old.bottom === entry.bottom &&
              old.territory.guild.prefix === entry.territory.guild.prefix && old.territory.hq === entry.territory.hq) {
            byName.delete(entry.name);
            if (old.territory.acquired !== entry.territory.acquired) {
              label.acquired = Date.parse(entry.territory.acquired);
              label.lastTextTime = -1;
            }
            label.entry = entry;
            if (this.territoryLabels[index] !== label) geometryChanged = true;
            return label;
          }
        }
        geometryChanged = true;
        return makeTerritoryLabels(entry, this.fontName);
      });
      geometryChanged ||= byName.size > 0;
      if (geometryChanged) {
        this.labels.removeChildren();
        for (const label of byName.values()) {
          label.group.destroy({ children: true });
          label.outline?.destroy();
        }
        for (const label of next) this.labels.addChild(label.group);
      }
      this.territoryLabels = next;
      if (this.selectedName) this.updateSelection();
    }
    if (previous?.entries !== layers.entries || previous.guildColors !== layers.guildColors || previous.fallbackColor !== layers.fallbackColor) {
      for (const label of this.territoryLabels) {
        const color = territoryGuildColor(label.entry.territory.guild, layers.guildColors, layers.fallbackColor);
        if (label.color !== color) redrawShapes = true;
        label.color = color;
      }
    }
    if (geometryChanged || redrawShapes) {
      this.shapes.clear();
      for (const label of this.territoryLabels) {
        this.shapes.rect(label.insetLeft, label.insetTop, label.width, label.height)
          .fill({ color: label.color, alpha: layers.opaqueFill ? 1 : TERRITORY_SHADE_ALPHA })
          .stroke({ color: label.color, width: TERRITORY_STROKE_WIDTH });
      }
    }
    if (geometryChanged || previous?.resourceData !== layers.resourceData) {
      this.resources.clear();
      for (const label of this.territoryLabels) {
        const colors = territoryResourceColors(layers.resourceData?.[label.entry.name]);
        for (const { color, x, y, width, height } of territoryResourceSections(colors, label.insetLeft, label.insetTop, label.width, label.height)) {
          this.resources.rect(x, y, width, height).fill({ color, alpha: RESOURCE_SHADE_ALPHA });
        }
      }
    }
    this.territoryLayers = layers;
    if (geometryChanged || previous?.productionData !== layers.productionData) this.updateIcons();
  }

  setIconImages(images: Partial<Record<MapIcon, HTMLImageElement>>) {
    for (const [name, image] of Object.entries(images)) {
      this.iconTextures[name as MapIcon] = new Texture({ source: new ImageSource({ resource: image, scaleMode: 'nearest' }) });
    }
    this.updateIcons(true);
  }

  private updateIcons(force = false) {
    const productionData = this.territoryLayers?.productionData;
    for (const label of this.territoryLabels) {
      const data = productionData?.[label.entry.name];
      if (!force && label.iconData === data) continue;
      label.iconData = data;
      for (const sprite of label.production) sprite.destroy();
      label.production = [];
      label.hq?.destroy();
      label.hq = null;
      const hqTexture = this.iconTextures[HQ_ICON];
      if (label.entry.territory.hq && hqTexture) {
        label.hq = new Sprite({ texture: hqTexture, anchor: 0.5 });
        label.group.addChild(label.hq);
      }
      for (const icon of productionIcons(label.entry.name, data)) {
        const texture = this.iconTextures[icon];
        if (!texture) continue;
        const sprite = new Sprite(texture);
        label.production.push(sprite);
        label.group.addChild(sprite);
      }
      label.lastLayoutZoom = 0;
    }
  }

  setSelectedName(name: string | null) {
    if (this.selectedName === name) return;
    this.selectedName = name;
    this.updateSelection();
  }

  private updateSelection() {
    this.selected = this.territoryLabels.find(label => label.entry.name === this.selectedName)?.entry ?? null;
    this.highlightZoom = 0;
  }

  setHovered(entry: MapTerritoryEntry | null) {
    const previous = this.hovered;
    if (previous === entry || (previous && entry && previous.name === entry.name &&
        previous.left === entry.left && previous.top === entry.top &&
        previous.right === entry.right && previous.bottom === entry.bottom)) return false;
    this.hovered = entry;
    this.highlightZoom = 0;
    return true;
  }

  private drawHighlights(zoom: number) {
    if (this.highlightZoom === zoom) return;
    this.highlightZoom = zoom;
    this.highlights.clear();
    const draw = (entry: MapTerritoryEntry, style: typeof TERRITORY_HIGHLIGHTS.hover) => {
      const inset = Math.min(style.width / (2 * zoom), (entry.right - entry.left) / 4, (entry.bottom - entry.top) / 4);
      this.highlights.rect(entry.left + inset, entry.top + inset,
        entry.right - entry.left - 2 * inset, entry.bottom - entry.top - 2 * inset)
        .fill({ color: style.color, alpha: style.alpha })
        .stroke({ color: style.color, width: style.width / zoom });
    };
    if (this.hovered && this.hovered.name !== this.selectedName) draw(this.hovered, TERRITORY_HIGHLIGHTS.hover);
    if (this.selected) draw(this.selected, TERRITORY_HIGHLIGHTS.selected);
  }

  setRoutes(routes: readonly { from: [number, number]; to: [number, number] }[]) {
    if (routes.length === this.routeData.length && routes.every(({ from, to }, i) => {
      const previous = this.routeData[i];
      return from[0] === previous.from[0] && from[1] === previous.from[1] && to[0] === previous.to[0] && to[1] === previous.to[1];
    })) return;
    this.routeData = routes;
    this.routes.clear();
    for (const { from, to } of routes) this.routes.moveTo(...from).lineTo(...to);
    if (routes.length) this.routes.stroke({ color: '#c8c8c8', width: 2.5 });
  }

  setOldRealm(realm: OldRealmArt | null, color: string, image?: HTMLImageElement) {
    this.oldRealm.visible = !!realm;
    if (!realm) return;
    if (this.oldRealmColor !== color) {
      this.oldRealmColor = color;
      const { left, top, width, height } = realm.cover;
      this.oldRealmCover.clear().rect(left, top, width, height).fill(color);
    }
    if (image && !this.oldRealmTexture) {
      this.oldRealmTexture = new Texture({ source: new ImageSource({ resource: image }) });
      const art = new Sprite(this.oldRealmTexture);
      art.position.set(realm.art.left, realm.art.top);
      art.width = realm.art.width;
      art.height = realm.art.height;
      this.oldRealm.addChild(art);
    }
  }

  paint({ x, y, zoom, width, height }: PixiMapView, now: number) {
    if (width <= 0 || height <= 0) return false;
    if (this.renderer.screen.width !== width || this.renderer.screen.height !== height) {
      this.renderer.resize(width, height);
    }
    this.world.position.set(x, y);
    this.world.scale.set(zoom);
    const territoryMode = this.showTerritories && !this.showLand;
    this.routes.visible = territoryMode && this.showRoutes;
    this.shapes.visible = this.labels.visible = this.outlines.visible = this.resources.visible = this.highlights.visible = territoryMode;
    this.land.visible = this.showTerritories && this.showLand;
    const left = -x / zoom;
    const top = -y / zoom;
    const right = left + width / zoom;
    const bottom = top + height / zoom;
    let flashing = false;
    if (territoryMode) {
      this.drawHighlights(zoom);
      for (const label of this.territoryLabels) {
        const { entry } = label;
        const visible = entry.left <= right && entry.right >= left && entry.top <= bottom && entry.bottom >= top;
        label.group.visible = visible;
        flashing = updateOutline(label, this.outlines, now, visible && this.showTimeOutlines) || flashing;
        if (visible) updateLabels(label, zoom, now, this.showGuildNames);
      }
    }
    const settling = this.land.visible && this.land.updateLabels(zoom, now);
    this.renderer.render(this.stage);
    return flashing || settling;
  }

  destroy() {
    this.stage.destroy({ children: true });
    this.terrain.destroy(true);
    for (const texture of Object.values(this.iconTextures)) texture.destroy(true);
    this.oldRealmTexture?.destroy(true);
    BitmapFont.uninstall(this.fontName);
    if (this.landFontName) BitmapFont.uninstall(this.landFontName);
  }
}
