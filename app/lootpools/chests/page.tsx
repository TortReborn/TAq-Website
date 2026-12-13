"use client";

import { useState, useSyncExternalStore } from 'react';
import { useLootChests } from '@/hooks/useLootpools';
import LootCarousel from './LootCarousel';
import LootModeSwitch, { type LootMode } from '../LootModeSwitch';
import ResetPanel from '../ResetPanel';
import { CHEST_SCREENS, cardHeight, PAGER_HEIGHT, type ChestKind } from '../loot-display';
import shell from '../shell.module.css';

const PANES: { mode: LootMode; kind: ChestKind; label: string }[] = [
  { mode: 'lootruns', kind: 'lootrun', label: 'Lootrun camps' },
  { mode: 'raids', kind: 'raid', label: 'Raids' },
];

const PAGE_PADDING = 32;
const CHROME_HEIGHT = 300;
const HEIGHT_TOLERANCE = 0.4;
const NARROW_VIEWPORT = 820;
const SERVER_VIEWPORT = '1440x900';

function subscribeToViewport(callback: () => void) {
  window.addEventListener('resize', callback);
  return () => window.removeEventListener('resize', callback);
}

function readViewport() {
  return `${window.innerWidth}x${window.innerHeight}`;
}

function fitScale(kind: ChestKind, viewport: string) {
  const [width, height] = viewport.split('x').map(Number);
  const sideButtons = width > NARROW_VIEWPORT ? 2 * (PAGER_HEIGHT + 6) : 0;
  const widthInTexels = CHEST_SCREENS[kind].width + sideButtons;
  const byWidth = (width - PAGE_PADDING) / widthInTexels;
  const byHeight = (height - CHROME_HEIGHT) / cardHeight(kind);
  const raw = Math.min(4, byWidth, Math.max(2, byHeight + HEIGHT_TOLERANCE));
  const px = raw >= 2 ? Math.floor(raw) : Math.max(1, Math.floor(raw * 20) / 20);
  return { px, iconScale: Math.min(4, Math.max(2, Math.ceil(px))) };
}

export default function LootpoolsPage() {
  const [mode, setMode] = useState<LootMode>('lootruns');
  const { data, loading, error, retry } = useLootChests();
  const viewport = useSyncExternalStore(subscribeToViewport, readViewport, () => SERVER_VIEWPORT);
  return (
    <div className={shell.page}>
      <header className={shell.header} data-page-enter="heading">
        <ResetPanel mode={mode} />
        <h1 data-shoreline-heading className={shell.title}>Weekly Lootpools</h1>
        <LootModeSwitch value={mode} onChange={setMode} />
      </header>

      {error ? (
        <div className={shell.error} role="alert">
          <p>{error}</p>
          <button type="button" className={shell.retry} onClick={retry}>Try again</button>
        </div>
      ) : (
        <div className={shell.panes}>
          {PANES.map((pane) => {
            const { px, iconScale } = fitScale(pane.kind, viewport);
            const selected = pane.mode === mode;
            return (
              <section
                key={pane.mode}
                id={`lootpools-panel-${pane.mode}`}
                role="tabpanel"
                aria-labelledby={`lootpools-tab-${pane.mode}`}
                className={shell.pane}
                data-selected={selected}
                inert={!selected}
              >
                <LootCarousel
                  kind={pane.kind}
                  label={pane.label}
                  pools={data ? (pane.mode === 'lootruns' ? data.lootruns : data.raids) : null}
                  px={px}
                  iconScale={iconScale}
                  loading={loading}
                />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
