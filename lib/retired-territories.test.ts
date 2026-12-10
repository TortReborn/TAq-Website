import { describe, it, expect } from 'vitest';
import {
  RETIRED_TERRITORIES,
  shouldRenderTerritory,
} from './retired-territories';

// ---------------------------------------------------------------------------
// RETIRED_TERRITORIES set contents
// ---------------------------------------------------------------------------

describe('RETIRED_TERRITORIES set', () => {
  // ── territories the user explicitly reported as problematic ───────────────
  it('contains all user-reported Light Forest territories', () => {
    const expected = [
      'Light Forest East Lower',
      'Light Forest East Mid',
      'Light Forest East Upper',
      'Light Forest Canyon',
      'Light Forest South Entrance',
      'Light Forest Entrance',
      'Light Forest North Entrance',
      'Light Forest North Exit',
      'Light Forest South Exit',
      'Light Forest West Lower',
      'Light Forest West Mid',
      'Light Forest West Upper',
    ];
    for (const name of expected) {
      expect(RETIRED_TERRITORIES.has(name), `Expected "${name}" to be retired`).toBe(true);
    }
  });

  it('contains all user-reported Realm of Light territories', () => {
    const expected = [
      'Spiraling Trees',
      'Light Realm Mushrooms',
      'Light Realm East',
      'Light Realm East Mid-Upper',
      'Light Realm Entrance Upper',
    ];
    for (const name of expected) {
      expect(RETIRED_TERRITORIES.has(name), `Expected "${name}" to be retired`).toBe(true);
    }
  });

  it('contains user-reported old camp territories', () => {
    expect(RETIRED_TERRITORIES.has('Red Camp')).toBe(true);
    expect(RETIRED_TERRITORIES.has('Green Camp')).toBe(true);
    expect(RETIRED_TERRITORIES.has('Black Camp')).toBe(true);
  });

  it('contains user-reported Aldorei and Ozoth territories', () => {
    const expected = [
      "Aldorei's River",
      "Aldorei's Waterfall",
      "Aldorei's North Exit",
      "Aldorei's Arch",
      // "Path to Ozoth's Spire" (lowercase-t) is the NEW post-Rekindled territory — NOT retired
      "Path To Ozoth's Spire Lower",
      "Path To Ozoth's Spire Mid",
      "Path To Ozoth's Spire Upper",
      'Abandoned Manor',
    ];
    for (const name of expected) {
      expect(RETIRED_TERRITORIES.has(name), `Expected "${name}" to be retired`).toBe(true);
    }
  });

  it('renders Road to Light Forest live in both capitalisation variants', () => {
    expect(shouldRenderTerritory('Road to Light Forest', 'live')).toBe(true);
    expect(shouldRenderTerritory('Road To Light Forest', 'live')).toBe(true);
  });

  // ── known-active territories must NOT be in the set ───────────────────────
  it('does NOT contain currently-active territories', () => {
    const active = [
      'Bantisu Air Temple',
      'Detlas',
      'Selchar',
      "Wolves' Den",
      'Maro Peaks',
      "Nomads' Refuge",
      'Lava Springs',
      'Trunkstump Goblin Camp',
      // These territories are ACTIVE (verified in DB through Feb 2026)
      // — they were wrongly classified as retired due to apostrophe mismatch in old DB entries
      "Krolton's Cave",
      "Ranol's Farm",
      "Jitak's Farm",
      "Cinfras's Small Farm",
      // Post-Rekindled active territory (lowercase-t, different from the old uppercase-T variants)
      "Path to Ozoth's Spire",
    ];
    for (const name of active) {
      expect(RETIRED_TERRITORIES.has(name), `"${name}" should NOT be retired`).toBe(false);
    }
  });

});

// ---------------------------------------------------------------------------
// shouldRenderTerritory — live mode
// ---------------------------------------------------------------------------

describe('shouldRenderTerritory — live mode', () => {
  it('returns false for all retired Light Forest territories', () => {
    const retired = [
      'Light Forest East Lower',
      'Light Forest East Mid',
      'Light Forest East Upper',
      'Light Forest Canyon',
      'Light Forest South Entrance',
    ];
    for (const name of retired) {
      expect(shouldRenderTerritory(name, 'live'), `"${name}" should not render in live mode`).toBe(false);
    }
  });

  it('returns false for Realm of Light territories in live mode', () => {
    expect(shouldRenderTerritory('Spiraling Trees', 'live')).toBe(false);
    expect(shouldRenderTerritory('Light Realm Mushrooms', 'live')).toBe(false);
    expect(shouldRenderTerritory('Light Realm East', 'live')).toBe(false);
  });

  it('returns true for active farm / cave territories in live mode (they are NOT retired)', () => {
    // These were previously misclassified as retired; verified active in DB through Feb 2026
    expect(shouldRenderTerritory("Krolton's Cave", 'live')).toBe(true);
    expect(shouldRenderTerritory("Ranol's Farm", 'live')).toBe(true);
    expect(shouldRenderTerritory("Jitak's Farm", 'live')).toBe(true);
    expect(shouldRenderTerritory("Cinfras's Small Farm", 'live')).toBe(true);
  });

  it('returns false for Red Camp / Green Camp / Black Camp in live mode', () => {
    expect(shouldRenderTerritory('Red Camp', 'live')).toBe(false);
    expect(shouldRenderTerritory('Green Camp', 'live')).toBe(false);
    expect(shouldRenderTerritory('Black Camp', 'live')).toBe(false);
  });

  it('returns true for known-active territories in live mode', () => {
    const active = ['Bantisu Air Temple', 'Detlas', 'Selchar', 'Maro Peaks'];
    for (const name of active) {
      expect(shouldRenderTerritory(name, 'live'), `"${name}" should render in live mode`).toBe(true);
    }
  });

});

// ---------------------------------------------------------------------------
// shouldRenderTerritory — history mode
// This is the core regression that caused Light Forest not to appear at Sep 2023
// ---------------------------------------------------------------------------

describe('shouldRenderTerritory — history mode', () => {
  it('returns true for Light Forest East Lower at any historical timestamp (regression: Sep 2 2023)', () => {
    // Before the fix, this returned false because RETIRED_TERRITORIES was applied
    // to history mode too, blocking Light Forest from appearing in 2023.
    expect(shouldRenderTerritory('Light Forest East Lower', 'history')).toBe(true);
  });

  it('returns true for ALL Light Forest territories in history mode', () => {
    const lightForest = [
      'Light Forest East Lower',
      'Light Forest East Mid',
      'Light Forest East Upper',
      'Light Forest Canyon',
      'Light Forest South Entrance',
      'Light Forest North Entrance',
      'Light Forest North Exit',
      'Light Forest South Exit',
      'Light Forest Entrance',
      'Light Forest West Lower',
      'Light Forest West Mid',
      'Light Forest West Upper',
    ];
    for (const name of lightForest) {
      expect(shouldRenderTerritory(name, 'history'), `"${name}" should render in history mode (it existed before removal)`).toBe(true);
    }
  });

  it('returns true for Realm of Light territories in history mode', () => {
    const realmOfLight = [
      'Spiraling Trees',
      'Light Realm Mushrooms',
      'Light Realm East',
      'Light Realm East Mid-Upper',
      'Light Realm Entrance Upper',
    ];
    for (const name of realmOfLight) {
      expect(shouldRenderTerritory(name, 'history'), `"${name}" should render in history mode`).toBe(true);
    }
  });

  it('returns true for active farm / cave territories in history mode', () => {
    expect(shouldRenderTerritory("Krolton's Cave", 'history')).toBe(true);
    expect(shouldRenderTerritory("Ranol's Farm", 'history')).toBe(true);
    expect(shouldRenderTerritory("Jitak's Farm", 'history')).toBe(true);
    expect(shouldRenderTerritory("Cinfras's Small Farm", 'history')).toBe(true);
  });

  it('returns true for Red Camp / Green Camp / Black Camp in history mode', () => {
    expect(shouldRenderTerritory('Red Camp', 'history')).toBe(true);
    expect(shouldRenderTerritory('Green Camp', 'history')).toBe(true);
    expect(shouldRenderTerritory('Black Camp', 'history')).toBe(true);
  });

  it('returns true for currently-active territories in history mode', () => {
    const active = ['Bantisu Air Temple', 'Detlas', 'Selchar'];
    for (const name of active) {
      expect(shouldRenderTerritory(name, 'history')).toBe(true);
    }
  });

  it('returns true for Aldorei and Ozoth territories in history mode', () => {
    const oldTerrs = [
      "Aldorei's River",
      "Aldorei's Waterfall",
      "Aldorei's North Exit",
      "Aldorei's Arch",
      "Path To Ozoth's Spire Lower",
      "Path To Ozoth's Spire Mid",
    ];
    for (const name of oldTerrs) {
      expect(shouldRenderTerritory(name, 'history'), `"${name}" should render in history mode`).toBe(true);
    }
  });

  it('returns true for Abandoned Manor in history mode', () => {
    expect(shouldRenderTerritory('Abandoned Manor', 'history')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Live/history mode is the ONLY dimension — both should allow unknown names
// ---------------------------------------------------------------------------

describe('shouldRenderTerritory — unknown / future territories', () => {
  it('returns true for unknown territory names in live mode (not retired = allow)', () => {
    expect(shouldRenderTerritory('Some Future Territory 2026', 'live')).toBe(true);
    expect(shouldRenderTerritory('New Region Alpha', 'live')).toBe(true);
  });

  it('returns true for unknown territory names in history mode', () => {
    expect(shouldRenderTerritory('Some Future Territory 2026', 'history')).toBe(true);
  });
});

