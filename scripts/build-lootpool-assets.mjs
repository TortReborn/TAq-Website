// Usage: node scripts/build-lootpool-assets.mjs <extracted Wynncraft server pack> <extracted vanilla client jar>
import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ResourcePack, renderItem, renderPlayerHead, tintColor } from './lib/minecraft-item-render.mjs';
import { createImage, cropImage, decodePng, encodePng, opaqueBounds } from './lib/minecraft-png.mjs';
import { lootRewardDisplayName } from '../lib/lootpool-names.ts';

const [packDir, vanillaDir] = process.argv.slice(2);
if (!packDir || !vanillaDir) {
  console.error('usage: node scripts/build-lootpool-assets.mjs <server pack dir> <vanilla client dir>');
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(repoRoot, 'public', 'images', 'lootpool');
const iconDir = path.join(publicDir, 'items');
const ICON_SCALES = [2, 3, 4];
const BANNER_ASCENT = 48;
const WYNN_API = 'https://api.wynncraft.com/v3';
const CLASSES = ['archer', 'assassin', 'mage', 'shaman', 'warrior'];
const GEAR_TYPES = new Set(['weapon', 'armour', 'accessory', 'tome', 'charm']);
const TIER_ORDER = ['mythic', 'fabled', 'legendary', 'rare', 'unique', 'set'];

const LOOTRUN_BANNERS = [
  'Canyon of the Lost Excursion (South)',
  'The Corkus Traversal',
  'Molten Heights Hike',
  'Sky Islands Exploration',
  'Silent Expanse Expedition',
  'The Fruma Foray (East)',
  'The Fruma Foray (West)',
  'Canyon of the Lost Excursion (North)',
];
const RAID_BANNERS = [
  'Nest of the Grootslangs',
  "Orphion's Nexus of Light",
  'The Canyon Colossus',
  'The Nameless Anomaly',
  'The Wartorn Palace',
];

const CHESTS = {
  lootrun: { texture: 'font/interface/lootrun/treasure.png', ascent: 60, slotX: 14, slotY: 101, columns: 9, rows: 4 },
  raid: { texture: 'font/interface/raid/treasure_preview.png', ascent: 101, slotX: 22, slotY: 160, columns: 9, rows: 3 },
};

const BUTTON = 'wynn/gui/menu_component/button';
const GUI_TEXTURES = {
  'switch-idle': `${BUTTON}/large_dark_gray.png`,
  'switch-hover': `${BUTTON}/large_gray.png`,
  'switch-active': `${BUTTON}/large_press_blue.png`,
  'nav': `${BUTTON}/small_blue.png`,
  'nav-press': `${BUTTON}/small_press_blue.png`,
  'nav-disabled': `${BUTTON}/small_press_dark_gray.png`,
  'arrow-left': 'wynn/gui/button/arrow_short_left_gray.png',
  'arrow-right': 'wynn/gui/button/arrow_short_right_gray.png',
  shiny: 'wynn/gui/layer/shiny.png',
};

const EXTRA_MODELS = {
  'Emerald Block': ['block/emerald_block'],
  'Liquified Emerald': ['item/experience_bottle'],
  'Ability Shard': ['item/wynn/player/ability_shard'],
  'Corkian Amplifier': ['item/wynn/augment/corkian_amplifier'],
  'Corkian Insulator': ['item/wynn/augment/corkian_insulator'],
  'Corkian Simulator': ['item/wynn/augment/corkian_simulator'],
  'Broken Dungeon Key': ['item/wynn/dungeon/key_broken'],
  'Ingredient Bag I': ['item/wynn/pouch/crafter_varied'],
  'Ingredient Bag II': ['item/wynn/pouch/crafter_packed'],
  'Ingredient Bag III': ['item/wynn/pouch/crafter_stuffed'],
  'Rift Mode Trinket': ['item/wynn/ingredient/portal_rift'],
  'Charm of the Corruption': ['item/wynn/charm/corruption'],
  'Charm of the Void': ['item/wynn/charm/void'],
  'Charm of the Worm': ['item/wynn/charm/worm'],
  'Charm of the Light': ['item/wynn/charm/light'],
  'Charm of the Stone': ['item/wynn/charm/stone'],
};

for (const rune of ['Uth', 'Az', 'Nii', 'Tol', 'Ek']) {
  EXTRA_MODELS[`${rune} Rune`] = [`item/wynn/rune/${rune.toLowerCase()}`];
}
for (const element of ['air', 'earth', 'fire', 'thunder', 'water']) {
  const label = element.charAt(0).toUpperCase() + element.slice(1);
  for (const [tier, roman] of ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'].entries()) {
    EXTRA_MODELS[`${label} Powder ${roman}`] = [`item/wynn/powder/${tier < 3 ? 'small' : 'large'}_${element}`];
  }
}
for (const color of ['pink', 'blue', 'green', 'red', 'purple', 'cyan', 'black', 'yellow', 'white', 'orange']) {
  EXTRA_MODELS[`${color.charAt(0).toUpperCase() + color.slice(1)} Ward`] = [`item/wynn/ward/${color}`];
}
for (const food of ['sugarcrunch_kibble', 'protein_rich_pellets', 'trail_mix', 'instant_mash', 'nosweat_nuggets', 'golden_blend', 'hearty_kibble']) {
  const name = food.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  EXTRA_MODELS[name] = [`item/wynn/mount/kibble/${food}`];
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

function writePng(file, image) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, encodePng(image));
}

function trimToContent(image) {
  const bounds = opaqueBounds(image);
  return bounds ? cropImage(image, bounds.x, bounds.y, bounds.width, bounds.height) : image;
}

function tintImage(image, rgb) {
  const out = createImage(image.width, image.height);
  for (let i = 0; i < image.pixels.length; i += 4) {
    out.pixels[i] = image.pixels[i] * rgb[0];
    out.pixels[i + 1] = image.pixels[i + 1] * rgb[1];
    out.pixels[i + 2] = image.pixels[i + 2] * rgb[2];
    out.pixels[i + 3] = image.pixels[i + 3];
  }
  return out;
}

function isBlank(image) {
  for (let i = 3; i < image.pixels.length; i += 4) {
    if (image.pixels[i] > 0) return false;
  }
  return true;
}

const slug = (value) => value.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function buildScreens(pack) {
  const screens = { chests: {}, banners: {} };

  for (const [kind, chest] of Object.entries(CHESTS)) {
    const image = pack.image(chest.texture);
    const bounds = opaqueBounds(image);
    writePng(path.join(publicDir, `chest-${kind}.png`), cropImage(image, bounds.x, bounds.y, bounds.width, bounds.height));
    screens.chests[kind] = {
      src: `/images/lootpool/chest-${kind}.png`,
      width: bounds.width,
      height: bounds.height,
      slotX: chest.slotX - bounds.x,
      slotY: chest.slotY - bounds.y,
      bannerTop: chest.ascent - BANNER_ASCENT - bounds.y,
      columns: chest.columns,
      rows: chest.rows,
    };
  }

  const banners = [
    ['font/interface/lootrun/title_treasure.png', LOOTRUN_BANNERS],
    ['font/interface/raid/title.png', RAID_BANNERS],
  ];
  for (const [texture, names] of banners) {
    const sheet = pack.image(texture);
    names.forEach((name, row) => {
      const rowImage = cropImage(sheet, 0, row * BANNER_ASCENT, sheet.width, BANNER_ASCENT);
      const bounds = opaqueBounds(rowImage);
      const strip = cropImage(rowImage, bounds.x, bounds.y, bounds.width, bounds.height);
      const file = `banner/${slug(name)}.png`;
      writePng(path.join(publicDir, file), strip);
      screens.banners[name] = { src: `/images/lootpool/${file}`, width: strip.width, height: strip.height, offsetY: bounds.y };
    });
  }

  screens.gui = {};
  for (const [name, texture] of Object.entries(GUI_TEXTURES)) {
    const source = pack.image(texture);
    const image = name === 'shiny' ? source : trimToContent(source);
    writePng(path.join(publicDir, 'gui', `${name}.png`), image);
    screens.gui[name] = { src: `/images/lootpool/gui/${name}.png`, width: image.width, height: image.height };
  }

  screens.tiers = {};
  const tab = pack.image('wynn/gui/layer/tier/tab.png');
  for (const tier of TIER_ORDER) {
    const layer = pack.resolveItem('potion', { floats: [614], strings: [`item_tier_${tier}`] })
      .find((entry) => entry.model?.endsWith('gui/layer/tier/tab'));
    if (!layer) continue;
    const rgb = tintColor(layer.tints[0]);
    writePng(path.join(publicDir, 'gui', `tab-${tier}.png`), tintImage(tab, rgb));
    screens.tiers[tier] = {
      tab: `/images/lootpool/gui/tab-${tier}.png`,
      color: `#${rgb.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`,
    };
  }

  screens.glyphs = buildGlyphs(pack);


  return screens;
}

function buildGlyphs(pack) {
  const font = pack.readJson('font/common.json');
  const glyphs = {};
  for (const provider of font.providers) {
    if (provider.type !== 'bitmap') continue;
    const sheet = pack.image(provider.file.replace(/^minecraft:/, ''));
    const cell = sheet.width / [...provider.chars[0]].length;
    provider.chars.forEach((row, rowIndex) => {
      [...row].forEach((char, column) => {
        const image = cropImage(sheet, column * cell, rowIndex * cell, cell, cell);
        const bounds = opaqueBounds(image);
        if (!bounds) return;
        const code = char.codePointAt(0).toString(16);
        const glyph = cropImage(image, bounds.x, 0, bounds.width, cell);
        writePng(path.join(publicDir, 'glyphs', `${code}.png`), glyph);
        glyphs[code] = { src: `/images/lootpool/glyphs/${code}.png`, width: glyph.width, height: glyph.height, lineHeight: provider.height ?? 8 };
      });
    });
  }
  return glyphs;
}

const rendered = new Map();

function storeIcon(key, render) {
  if (rendered.has(key)) return rendered.get(key);
  const images = ICON_SCALES.map((scale) => [scale, render(16 * scale)]);
  if (images.every(([, image]) => isBlank(image))) {
    rendered.set(key, null);
    return null;
  }
  for (const [scale, image] of images) {
    writePng(path.join(iconDir, `${scale}x`, `${key}.png`), image);
  }
  rendered.set(key, key);
  return key;
}

function iconFromAttribute(pack, value) {
  const item = value.id.split(':').pop();
  const data = value.customModelData || {};
  const layers = pack
    .resolveItem(item, { floats: data.rangeDispatch || [], strings: [], flags: data.flags || [] })
    .filter((layer) => layer.model && !layer.model.includes('/gui/layer/'));
  if (layers.length === 0) return null;
  const key = slug(layers.map((layer) => layer.model.replace(/^item\/wynn\//, '')).join('-'));
  return storeIcon(key, (size) => renderItem(pack, layers, size));
}

async function iconFromSkin(hash, skinCache) {
  const key = `head-${hash.slice(0, 16)}`;
  if (rendered.has(key)) return rendered.get(key);
  const cacheFile = path.join(skinCache, `${hash}.png`);
  if (!existsSync(cacheFile)) {
    const response = await fetch(`https://textures.minecraft.net/texture/${hash}`);
    if (!response.ok) return null;
    mkdirSync(skinCache, { recursive: true });
    writeFileSync(cacheFile, Buffer.from(await response.arrayBuffer()));
  }
  const skin = decodePng(readFileSync(cacheFile));
  return storeIcon(key, (size) => renderPlayerHead(skin, size));
}

async function main() {
  const pack = new ResourcePack([packDir, vanillaDir]);
  rmSync(publicDir, { recursive: true, force: true });
  mkdirSync(iconDir, { recursive: true });

  const screens = buildScreens(pack);
  const icons = {};
  const skinCache = path.join(repoRoot, 'node_modules', '.cache', 'lootpool-skins');

  const items = await fetchJson(`${WYNN_API}/item/database?fullResult`);
  for (const item of Array.isArray(items) ? items : Object.values(items)) {
    if (!GEAR_TYPES.has(item.type) || !item.icon) continue;
    const icon = item.icon.format === 'skin'
      ? await iconFromSkin(item.icon.value, skinCache)
      : iconFromAttribute(pack, item.icon.value);
    if (!icon) continue;
    for (const name of [item.internalName, item.displayName]) {
      if (name) icons[name] = icon;
    }
  }

  for (const className of CLASSES) {
    const aspects = await fetchJson(`${WYNN_API}/aspects/${className}`);
    for (const aspect of Array.isArray(aspects) ? aspects : Object.values(aspects)) {
      const icon = aspect.icon?.format === 'attribute' ? iconFromAttribute(pack, aspect.icon.value) : null;
      if (icon) icons[aspect.name] = icon;
    }
  }

  for (const [name, models] of Object.entries(EXTRA_MODELS)) {
    const key = slug(models.map((model) => model.replace(/^item\/wynn\//, '')).join('-'));
    const icon = storeIcon(key, (size) => renderItem(pack, models.map((model) => ({ model, tints: [] })), size));
    if (icon) icons[name] = icon;
    else console.warn(`no icon for ${name}`);
  }

  const pools = await fetchJson(`${WYNN_API}/map/loot-pools?level=106`);
  const missing = new Set();
  for (const pool of pools) {
    for (const reward of pool.rewards || []) {
      const name = lootRewardDisplayName(reward.name);
      if (!icons[name] && !icons[name.replace(/\s+[IVX]+$/, '')] && !/^Broken .+ Key$/.test(name)) missing.add(name);
    }
  }

  const sortedIcons = Object.fromEntries(Object.entries(icons).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(path.join(repoRoot, 'lib', 'lootpool-icons.json'), `${JSON.stringify(sortedIcons)}\n`);
  writeFileSync(path.join(repoRoot, 'lib', 'lootpool-screens.json'), `${JSON.stringify(screens, null, 2)}\n`);

  console.log(`${Object.keys(icons).length} names, ${[...rendered.values()].filter(Boolean).length} icons`);
  if (missing.size) console.log(`current rewards without an icon: ${[...missing].join(', ')}`);
}

await main();
