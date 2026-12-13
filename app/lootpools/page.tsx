"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useLootPrices, useWeeklyLoot } from '@/hooks/useLootpools';
import GambitPanel from './GambitPanel';
import LootModeSwitch, { type LootMode } from './LootModeSwitch';
import { LootTooltipProvider } from './LootTooltip';
import PoolCarousel from './PoolCarousel';
import ResetPanel from './ResetPanel';
import WardSetTracker from './WardSetTracker';
import shell from './shell.module.css';
import styles from './lootpools.module.css';

const MODES: { mode: LootMode; label: string }[] = [
  { mode: 'lootruns', label: 'Lootrun camps' },
  { mode: 'raids', label: 'Raids' },
];

function usePageTop(ref: React.RefObject<HTMLElement | null>) {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setTop(Math.round(element.getBoundingClientRect().top + window.scrollY));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ref]);
  return top;
}

function SkeletonCards() {
  return (
    <div className={styles.skeletonCards} aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div key={index} className={styles.skeletonCard}>
          <div className={styles.skeletonHeader} />
          {Array.from({ length: 7 }, (_, row) => <div key={row} className={styles.skeletonRow} />)}
        </div>
      ))}
    </div>
  );
}

export default function LootpoolsPage() {
  const [mode, setMode] = useState<LootMode>('lootruns');
  const { data, error, retry } = useWeeklyLoot();
  const prices = useLootPrices();
  const pageRef = useRef<HTMLDivElement>(null);
  const top = usePageTop(pageRef);

  return (
    <LootTooltipProvider>
      <div ref={pageRef} className={styles.page} style={{ '--page-top': `${top}px` } as CSSProperties}>
        <header className={`${shell.header} ${styles.header}`} data-page-enter="heading">
          <ResetPanel mode={mode} />
          <h1 data-shoreline-heading className={shell.title}>Weekly Lootpools</h1>
          <LootModeSwitch value={mode} onChange={setMode} />
        </header>

        <div className={styles.body}>
          {error ? (
            <div className={shell.error} role="alert">
              <p>{error}</p>
              <button type="button" className={shell.retry} onClick={retry}>Try again</button>
            </div>
          ) : (
            <div className={styles.panes}>
              {MODES.map(({ mode: paneMode, label }) => {
                const selected = paneMode === mode;
                const pools = data?.[paneMode];
                return (
                  <div
                    key={paneMode}
                    id={`lootpools-panel-${paneMode}`}
                    role="tabpanel"
                    aria-labelledby={`lootpools-tab-${paneMode}`}
                    className={styles.pane}
                    data-selected={selected}
                    inert={!selected}
                  >
                    {pools
                      ? <PoolCarousel pools={pools} prices={prices.data?.prices ?? null} label={label} />
                      : <SkeletonCards />}
                    {paneMode === 'raids' && data && (
                      <GambitPanel gambits={data.gambits.entries} resetsAt={data.gambits.resetsAt} />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <aside className={styles.rail} data-page-enter="after" aria-label="Ward market">
            <WardSetTracker wardSet={prices.data?.wardSet ?? null} loading={prices.loading} />
          </aside>
        </div>
      </div>
    </LootTooltipProvider>
  );
}
