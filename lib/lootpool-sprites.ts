import { getClassForAspect } from './aspect-class-map';
import { classImageMap, getImageForItem, getWardImage, mythicImageMap, raidImageMap } from './lootpool-images';

const MYTHIC_SPRITES = new Set(Object.values(mythicImageMap));

const RAID_KEYS: Record<string, string> = {
  'The Nameless Anomaly': 'TNA',
  'The Canyon Colossus': 'TCC',
  "Orphion's Nexus of Light": 'NOL',
  'Nest of the Grootslangs': 'NOTG',
  'The Wartorn Palace': 'WTP',
};

export function mythicSprite(name: string, apiIconName?: string): string {
  if (mythicImageMap[name]) return `/images/mythics/${mythicImageMap[name]}`;
  const fromApi = apiIconName ? `${apiIconName}.png` : null;
  if (fromApi && MYTHIC_SPRITES.has(fromApi)) return `/images/mythics/${fromApi}`;
  return `/images/mythics/${getImageForItem(name)}`;
}

export function wardSprite(name: string): string | null {
  const file = getWardImage(name);
  return file ? `/images/wards/${file}` : null;
}

export function aspectSprite(name: string, requiredClass?: string): string | null {
  const className = requiredClass?.toLowerCase() || getClassForAspect(name);
  const file = className ? classImageMap[className] : undefined;
  return file ? `/images/raids/${file}` : null;
}

export function raidEmblem(name: string): string | null {
  const raid = RAID_KEYS[name];
  return raid ? `/images/raids/${raidImageMap[raid] ?? `${raid}.png`}` : null;
}
