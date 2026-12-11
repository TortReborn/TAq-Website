import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createImage, blendOver, decodePng } from './minecraft-png.mjs';

const stripNamespace = (ref) => ref.split(':').pop();

export class ResourcePack {
  constructor(roots) {
    this.assetRoots = [roots].flat().map((root) => path.join(root, 'assets', 'minecraft'));
    this.itemCache = new Map();
    this.modelCache = new Map();
    this.textureCache = new Map();
  }

  find(relative) {
    return this.assetRoots.map((root) => path.join(root, relative)).find((file) => existsSync(file)) || null;
  }

  readJson(relative) {
    const file = this.find(relative);
    return file ? JSON.parse(readFileSync(file, 'utf8')) : null;
  }

  item(name) {
    if (!this.itemCache.has(name)) {
      this.itemCache.set(name, this.readJson(`items/${name}.json`));
    }
    return this.itemCache.get(name);
  }

  model(ref) {
    const key = stripNamespace(ref);
    if (!this.modelCache.has(key)) {
      this.modelCache.set(key, this.readJson(`models/${key}.json`));
    }
    return this.modelCache.get(key);
  }

  image(relative) {
    if (!this.textureCache.has(relative)) {
      const file = this.find(path.join('textures', relative));
      this.textureCache.set(relative, file ? decodePng(readFileSync(file)) : this.permutedImage(relative));
    }
    return this.textureCache.get(relative);
  }

  permutations() {
    if (!this.permutationIndex) {
      this.permutationIndex = new Map();
      for (const root of [...this.assetRoots].reverse()) {
        const file = path.join(root, 'atlases', 'blocks.json');
        if (!existsSync(file)) continue;
        for (const source of JSON.parse(readFileSync(file, 'utf8')).sources || []) {
          if (stripNamespace(source.type || '') !== 'paletted_permutations') continue;
          const separator = source.separator ?? '_';
          for (const texture of source.textures) {
            for (const [suffix, palette] of Object.entries(source.permutations)) {
              this.permutationIndex.set(`${stripNamespace(texture)}${separator}${suffix}`, {
                base: stripNamespace(texture),
                key: stripNamespace(source.palette_key),
                palette: stripNamespace(palette),
              });
            }
          }
        }
      }
    }
    return this.permutationIndex;
  }

  permutedImage(relative) {
    const entry = this.permutations().get(relative.replace(/\.png$/, ''));
    if (!entry) return null;
    const base = this.image(`${entry.base}.png`);
    const key = this.image(`${entry.key}.png`);
    const palette = this.image(`${entry.palette}.png`);
    if (!base || !key || !palette) return null;

    const paletteIndex = new Map();
    for (let i = 0; i < key.pixels.length && i < palette.pixels.length; i += 4) {
      const rgb = (key.pixels[i] << 16) | (key.pixels[i + 1] << 8) | key.pixels[i + 2];
      if (!paletteIndex.has(rgb)) paletteIndex.set(rgb, i);
    }

    const out = createImage(base.width, base.height);
    for (let i = 0; i < base.pixels.length; i += 4) {
      const rgb = (base.pixels[i] << 16) | (base.pixels[i + 1] << 8) | base.pixels[i + 2];
      const at = paletteIndex.get(rgb);
      const [source, index] = at === undefined ? [base.pixels, i] : [palette.pixels, at];
      out.pixels[i] = source[index];
      out.pixels[i + 1] = source[index + 1];
      out.pixels[i + 2] = source[index + 2];
      out.pixels[i + 3] = (base.pixels[i + 3] * source[index + 3]) / 255;
    }
    return out;
  }

  texture(ref) {
    const relative = `${stripNamespace(ref)}.png`;
    const image = this.image(relative);
    if (!image) return null;

    const metaFile = this.find(path.join('textures', `${relative}.mcmeta`));
    if (!metaFile || image.height === image.width) {
      return image;
    }

    const animation = JSON.parse(readFileSync(metaFile, 'utf8')).animation || {};
    const frameWidth = animation.width || Math.min(image.width, image.height);
    const frameHeight = animation.height || frameWidth;
    const firstFrame = animation.frames?.[0];
    const index = typeof firstFrame === 'object' ? firstFrame.index : firstFrame || 0;
    const columns = Math.max(1, Math.floor(image.width / frameWidth));
    const frame = createImage(frameWidth, frameHeight);
    const offsetX = (index % columns) * frameWidth;
    const offsetY = Math.floor(index / columns) * frameHeight;
    for (let y = 0; y < frameHeight; y += 1) {
      const from = ((offsetY + y) * image.width + offsetX) * 4;
      frame.pixels.set(image.pixels.subarray(from, from + frameWidth * 4), y * frameWidth * 4);
    }
    return frame;
  }

  resolveItem(itemName, { floats = [], strings = [], flags = [] } = {}) {
    const definition = this.item(itemName);
    if (!definition) return [];
    const out = [];
    this.evaluate(definition.model, { floats, strings, flags }, out);
    return out;
  }

  evaluate(node, context, out) {
    const type = stripNamespace(node.type || '');
    const property = node.property ? stripNamespace(node.property) : '';

    if (type === 'model') {
      out.push({ model: node.model, tints: node.tints || [] });
    } else if (type === 'composite') {
      for (const child of node.models) this.evaluate(child, context, out);
    } else if (type === 'condition') {
      const index = node.index || 0;
      const value = property === 'custom_model_data' && !!context.flags[index];
      this.evaluate(value ? node.on_true : node.on_false, context, out);
    } else if (type === 'select') {
      let value = null;
      if (property === 'display_context') value = 'gui';
      if (property === 'custom_model_data') value = context.strings[node.index || 0] ?? null;
      const match = node.cases?.find((entry) => [entry.when].flat().includes(value));
      if (match) this.evaluate(match.model, context, out);
      else if (node.fallback) this.evaluate(node.fallback, context, out);
    } else if (type === 'range_dispatch') {
      const raw = property === 'custom_model_data' ? context.floats[node.index || 0] : undefined;
      let chosen = null;
      if (raw !== undefined) {
        const value = raw * (node.scale ?? 1);
        for (const entry of node.entries) {
          if (entry.threshold <= value && (!chosen || entry.threshold >= chosen.threshold)) chosen = entry;
        }
      }
      if (chosen) this.evaluate(chosen.model, context, out);
      else if (node.fallback) this.evaluate(node.fallback, context, out);
    } else if (type === 'special') {
      out.push({ special: node.model, tints: [] });
    }
  }

  flatten(ref) {
    const textures = {};
    let elements = null;
    let display = {};
    let guiLight = null;
    let generated = false;
    let current = ref;
    const seen = new Set();

    while (current && !seen.has(current)) {
      seen.add(current);
      const key = stripNamespace(current);
      if (key === 'item/generated' || key === 'builtin/generated') {
        generated = true;
        break;
      }
      const model = this.model(current);
      if (!model) break;
      for (const [name, value] of Object.entries(model.textures || {})) {
        if (!(name in textures)) textures[name] = value;
      }
      if (!elements && model.elements) elements = model.elements;
      if (model.display) display = { ...model.display, ...display };
      if (!guiLight && model.gui_light) guiLight = model.gui_light;
      current = model.parent;
    }

    const resolveTexture = (value) => {
      let result = value;
      for (let depth = 0; typeof result === 'string' && result.startsWith('#') && depth < 10; depth += 1) {
        result = textures[result.slice(1)];
      }
      return result;
    };

    const layers = [];
    for (let i = 0; textures[`layer${i}`]; i += 1) layers.push(resolveTexture(textures[`layer${i}`]));

    return { elements, layers, display, guiLight: guiLight || 'side', generated: generated || !elements, resolveTexture };
  }
}

export function tintColor(tint) {
  if (!tint) return [1, 1, 1];
  const value = tint.value ?? tint.default;
  if (Array.isArray(value)) return value.slice(0, 3);
  if (typeof value === 'number') {
    const rgb = value >>> 0;
    return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255];
  }
  return [1, 1, 1];
}

const FACE_CORNERS = {
  north: ([x1, y1, z1], [x2, y2]) => [[x2, y2, z1], [x1, y2, z1], [x1, y1, z1], [x2, y1, z1]],
  south: ([x1, y1], [x2, y2, z2]) => [[x1, y2, z2], [x2, y2, z2], [x2, y1, z2], [x1, y1, z2]],
  east: ([, y1, z1], [x2, y2, z2]) => [[x2, y2, z2], [x2, y2, z1], [x2, y1, z1], [x2, y1, z2]],
  west: ([x1, y1, z1], [, y2, z2]) => [[x1, y2, z1], [x1, y2, z2], [x1, y1, z2], [x1, y1, z1]],
  up: ([x1, , z1], [x2, y2, z2]) => [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]],
  down: ([x1, y1, z1], [x2, , z2]) => [[x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [x1, y1, z1]],
};

const DEFAULT_UV = {
  north: ([x1, y1], [x2, y2]) => [16 - x2, 16 - y2, 16 - x1, 16 - y1],
  south: ([x1, y1], [x2, y2]) => [x1, 16 - y2, x2, 16 - y1],
  east: ([, y1, z1], [, y2, z2]) => [16 - z2, 16 - y2, 16 - z1, 16 - y1],
  west: ([, y1, z1], [, y2, z2]) => [z1, 16 - y2, z2, 16 - y1],
  up: ([x1, , z1], [x2, , z2]) => [x1, z1, x2, z2],
  down: ([x1, , z1], [x2, , z2]) => [x1, 16 - z2, x2, 16 - z1],
};

const toRadians = (degrees) => (degrees * Math.PI) / 180;

function rotateAxis([x, y, z], axis, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  if (axis === 'x') return [x, y * c - z * s, y * s + z * c];
  if (axis === 'y') return [x * c + z * s, y, -x * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
}

function eulerXYZ(vector, [rx, ry, rz]) {
  return rotateAxis(rotateAxis(rotateAxis(vector, 'z', toRadians(rz)), 'y', toRadians(ry)), 'x', toRadians(rx));
}

function elementTransform(element) {
  const rotation = element.rotation;
  if (!rotation || !rotation.angle) return (point) => point;
  const origin = rotation.origin || [8, 8, 8];
  const angle = toRadians(rotation.angle);
  const rescale = rotation.rescale ? 1 / Math.cos(angle) : 1;
  return (point) => {
    const local = point.map((value, i) => value - origin[i]);
    const rotated = rotateAxis(local, rotation.axis, angle);
    return rotated.map((value, i) => {
      const scaled = rescale !== 1 && i !== 'xyz'.indexOf(rotation.axis) ? value * rescale : value;
      return scaled + origin[i];
    });
  };
}

function sampleTexture(texture, u, v) {
  const x = Math.min(texture.width - 1, Math.max(0, Math.floor(u * texture.width)));
  const y = Math.min(texture.height - 1, Math.max(0, Math.floor(v * texture.height)));
  const i = (y * texture.width + x) * 4;
  return texture.pixels.subarray(i, i + 4);
}

const LIGHT_A = normalize([0.2, 1, -0.7]);
const LIGHT_B = normalize([-0.2, 1, 0.7]);

function normalize([x, y, z]) {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function faceBrightness(normal) {
  const dot = (light) => Math.max(0, normal[0] * light[0] + normal[1] * light[1] + normal[2] * light[2]);
  return Math.min(1, 0.4 + 0.6 * (dot(LIGHT_A) + dot(LIGHT_B)));
}

export function renderModel(pack, ref, tints, size) {
  const flat = pack.flatten(ref);
  const image = createImage(size, size);

  if (flat.generated) {
    const gui = flat.display.gui || {};
    const [scaleX, scaleY] = gui.scale || [1, 1];
    const [shiftX, shiftY] = (gui.translation || [0, 0]).map((value) => value / 16);
    flat.layers.forEach((layer, index) => {
      const texture = pack.texture(layer);
      if (!texture) return;
      const [r, g, b] = tintColor(tints[index]);
      const layerImage = createImage(size, size);
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const u = ((x + 0.5) / size - 0.5 - shiftX) / scaleX + 0.5;
          const v = ((y + 0.5) / size - 0.5 + shiftY) / scaleY + 0.5;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          const texel = sampleTexture(texture, u, v);
          const out = (y * size + x) * 4;
          layerImage.pixels[out] = texel[0] * r;
          layerImage.pixels[out + 1] = texel[1] * g;
          layerImage.pixels[out + 2] = texel[2] * b;
          layerImage.pixels[out + 3] = texel[3];
        }
      }
      blendOver(image, layerImage);
    });
    return image;
  }

  const gui = flat.display.gui || {};
  const scale = gui.scale || [1, 1, 1];
  const rotation = gui.rotation || [0, 0, 0];
  const translation = (gui.translation || [0, 0, 0]).map((value) => Math.max(-80, Math.min(80, value)) / 16);
  const shaded = flat.guiLight !== 'front';
  const depth = new Float32Array(size * size).fill(-Infinity);

  const project = (point) => {
    const centered = point.map((value, i) => (value / 16 - 0.5) * scale[i]);
    const rotated = eulerXYZ(centered, rotation);
    const placed = rotated.map((value, i) => value + translation[i]);
    return [(placed[0] + 0.5) * size, (0.5 - placed[1]) * size, placed[2]];
  };

  for (const element of flat.elements) {
    const transform = elementTransform(element);
    for (const [faceName, face] of Object.entries(element.faces || {})) {
      const texture = pack.texture(flat.resolveTexture(face.texture) || '');
      if (!texture || !FACE_CORNERS[faceName]) continue;

      const corners = FACE_CORNERS[faceName](element.from, element.to).map(transform).map(project);
      const [u1, v1, u2, v2] = face.uv || DEFAULT_UV[faceName](element.from, element.to);
      const uvCorners = [[u1, v1], [u2, v1], [u2, v2], [u1, v2]];
      const steps = ((face.rotation || 0) / 90) % 4;
      const uvs = corners.map((_, i) => uvCorners[(i - steps + 4) % 4].map((value) => value / 16));

      const edgeA = corners[1].map((value, i) => value - corners[0][i]);
      const edgeB = corners[3].map((value, i) => value - corners[0][i]);
      const screenNormal = normalize([
        edgeA[1] * edgeB[2] - edgeA[2] * edgeB[1],
        edgeA[2] * edgeB[0] - edgeA[0] * edgeB[2],
        edgeA[0] * edgeB[1] - edgeA[1] * edgeB[0],
      ]);
      const normal = [screenNormal[0], -screenNormal[1], screenNormal[2]].map((value) => -value);
      const brightness = shaded ? faceBrightness(normal) : 1;
      const tint = face.tintindex !== undefined ? tintColor(tints[face.tintindex]) : [1, 1, 1];

      for (const triangle of [[0, 1, 2], [0, 2, 3]]) {
        rasterizeTriangle(triangle.map((i) => corners[i]), triangle.map((i) => uvs[i]), (x, y, z, u, v) => {
          const index = y * size + x;
          if (z <= depth[index]) return;
          const texel = sampleTexture(texture, u, v);
          if (texel[3] < 26) return;
          depth[index] = z;
          const out = index * 4;
          image.pixels[out] = texel[0] * tint[0] * brightness;
          image.pixels[out + 1] = texel[1] * tint[1] * brightness;
          image.pixels[out + 2] = texel[2] * tint[2] * brightness;
          image.pixels[out + 3] = texel[3];
        }, size);
      }
    }
  }

  return image;
}

function rasterizeTriangle(points, uvs, plot, size) {
  const [a, b, c] = points;
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-9) return;

  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
      const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
      const u = w0 * uvs[0][0] + w1 * uvs[1][0] + w2 * uvs[2][0];
      const v = w0 * uvs[0][1] + w1 * uvs[1][1] + w2 * uvs[2][1];
      plot(x, y, z, Math.min(0.9999, Math.max(0, u)), Math.min(0.9999, Math.max(0, v)));
    }
  }
}

export function renderItem(pack, layers, size) {
  const image = createImage(size, size);
  for (const layer of layers) {
    if (!layer.model) continue;
    blendOver(image, renderModel(pack, layer.model, layer.tints, size));
  }
  return image;
}

export function renderPlayerHead(skin, size) {
  const image = createImage(size, size);
  const depth = new Float32Array(size * size).fill(-Infinity);
  const rotation = [30, 225, 0];
  const faces = {
    up: [8, 0], down: [16, 0], north: [8, 8], south: [24, 8], east: [0, 8], west: [16, 8],
  };

  const drawCube = (offsetU, inflate) => {
    const from = [4 - inflate, 4 - inflate, 4 - inflate];
    const to = [12 + inflate, 12 + inflate, 12 + inflate];
    const project = (point) => {
      const centered = point.map((value) => (value / 16 - 0.5) * 1.05);
      const rotated = eulerXYZ(centered, rotation);
      return [(rotated[0] + 0.5) * size, (0.5 - rotated[1]) * size, rotated[2]];
    };
    for (const [faceName, [u, v]] of Object.entries(faces)) {
      const corners = FACE_CORNERS[faceName](from, to).map(project);
      const uvCorners = [[u + offsetU, v], [u + offsetU + 8, v], [u + offsetU + 8, v + 8], [u + offsetU, v + 8]]
        .map(([x, y]) => [x / skin.width, y / skin.height]);
      const edgeA = corners[1].map((value, i) => value - corners[0][i]);
      const edgeB = corners[3].map((value, i) => value - corners[0][i]);
      const n = normalize([
        edgeA[1] * edgeB[2] - edgeA[2] * edgeB[1],
        edgeA[2] * edgeB[0] - edgeA[0] * edgeB[2],
        edgeA[0] * edgeB[1] - edgeA[1] * edgeB[0],
      ]);
      const brightness = faceBrightness([-n[0], n[1], -n[2]]);
      for (const triangle of [[0, 1, 2], [0, 2, 3]]) {
        rasterizeTriangle(triangle.map((i) => corners[i]), triangle.map((i) => uvCorners[i]), (x, y, z, su, sv) => {
          const index = y * size + x;
          if (z <= depth[index]) return;
          const texel = sampleTexture(skin, su, sv);
          if (texel[3] < 26) return;
          depth[index] = z;
          const out = index * 4;
          image.pixels[out] = texel[0] * brightness;
          image.pixels[out + 1] = texel[1] * brightness;
          image.pixels[out + 2] = texel[2] * brightness;
          image.pixels[out + 3] = 255;
        }, size);
      }
    }
  };

  drawCube(0, 0);
  drawCube(32, 0.5);
  return image;
}
