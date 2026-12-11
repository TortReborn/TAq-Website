"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { shinyTrackerDescription } from '@/lib/shiny-trackers';
import { createPortal } from 'react-dom';
import type { AspectTooltip, LootTooltip as LootTooltipData } from '@/lib/lootpool-weekly';
import { formatEmeralds, type MarketPrice } from '@/lib/wynnventory-prices';
import WynnText from './WynnText';
import styles from './tooltip.module.css';

const GAP = 12;
const EDGE = 8;
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

type Open = {
  id: string;
  tooltip: LootTooltipData;
  anchor: HTMLElement;
  shiny?: { tracker?: string };
  price?: MarketPrice | null;
};

type TooltipApi = {
  isOpen: (id: string) => boolean;
  subscribe: (listener: () => void) => () => void;
  toggle: (open: Open) => void;
  hide: () => void;
  stepTier: (delta: number) => boolean;
};

const TooltipContext = createContext<TooltipApi | null>(null);

export function useLootTooltip() {
  const api = useContext(TooltipContext);
  if (!api) throw new Error('useLootTooltip must be used inside LootTooltipProvider');
  return api;
}

export function useTooltipOpen(id: string) {
  const api = useLootTooltip();
  return useSyncExternalStore(api.subscribe, () => api.isOpen(id), () => false);
}

function tierCount(tooltip: LootTooltipData) {
  return tooltip.kind === 'aspect' ? tooltip.tiers.length : 0;
}

export function LootTooltipProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [tier, setTier] = useState(1);
  const openRef = useRef(open);
  const listeners = useRef(new Set<() => void>());

  useEffect(() => {
    openRef.current = open;
    listeners.current.forEach((listener) => listener());
  }, [open]);

  const hide = useCallback(() => setOpen(null), []);

  const toggle = useCallback((next: Open) => {
    setOpen((current) => (current?.id === next.id ? null : next));
  }, []);

  const stepTier = useCallback((delta: number) => {
    const current = openRef.current;
    if (!current || current.tooltip.kind !== 'aspect') return false;
    const count = tierCount(current.tooltip);
    setTier((value) => Math.min(count, Math.max(1, Math.min(value, count) + delta)));
    return true;
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (open.anchor.contains(target) || document.getElementById('loot-tooltip')?.contains(target)) return;
      hide();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, hide]);

  const api = useMemo<TooltipApi>(() => ({
    isOpen: (id: string) => openRef.current?.id === id,
    subscribe: (listener: () => void) => {
      listeners.current.add(listener);
      return () => listeners.current.delete(listener);
    },
    toggle,
    hide,
    stepTier,
  }), [toggle, hide, stepTier]);

  return (
    <TooltipContext.Provider value={api}>
      {children}
      {open && createPortal(
        <FloatingTooltip
          open={open}
          tier={tier}
          onTier={setTier}
          onBlurOut={hide}
        />,
        document.body,
      )}
    </TooltipContext.Provider>
  );
}

function FloatingTooltip({ open, tier, onTier, onBlurOut }: {
  open: Open;
  tier: number;
  onTier: (tier: number) => void;
  onBlurOut: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; side: string; maxHeight?: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const element = ref.current;
      if (!element || !open.anchor.isConnected) return;
      const anchor = open.anchor.getBoundingClientRect();
      const { width } = element.getBoundingClientRect();
      const height = element.scrollHeight + element.offsetHeight - element.clientHeight;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;

      let left = anchor.right + GAP;
      let top = Math.min(Math.max(anchor.top - 4, EDGE), viewportHeight - height - EDGE);
      let side = 'right';
      if (left + width > viewportWidth - EDGE) {
        left = anchor.left - GAP - width;
        side = 'left';
      }
      let maxHeight: number | undefined;
      if (left < EDGE) {
        left = Math.min(Math.max(anchor.left, EDGE), viewportWidth - width - EDGE);
        const spaceBelow = viewportHeight - anchor.bottom - GAP - EDGE;
        const spaceAbove = anchor.top - GAP - EDGE;
        const fitsBelow = height <= spaceBelow;
        const useBelow = fitsBelow || (height > spaceAbove && spaceBelow >= spaceAbove);
        if (!fitsBelow && height > spaceAbove) maxHeight = Math.max(spaceBelow, spaceAbove);
        const shown = Math.min(height, maxHeight ?? height);
        top = useBelow ? anchor.bottom + GAP : anchor.top - GAP - shown;
        side = useBelow ? 'below' : 'above';
      } else if (height > viewportHeight - 2 * EDGE) {
        maxHeight = viewportHeight - 2 * EDGE;
        top = EDGE;
      }
      setPosition({ left: Math.max(EDGE, left), top: Math.max(EDGE, top), side, maxHeight });
    };

    place();
    const observer = new ResizeObserver(place);
    if (ref.current) observer.observe(ref.current);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open.anchor, open.id]);

  const { tooltip } = open;

  return (
    <div
      id="loot-tooltip"
      ref={ref}
      role="tooltip"
      className={styles.tooltip}
      data-side={position?.side}
      data-ready={position !== null}
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        maxHeight: position?.maxHeight,
        '--tier-color': tooltip.color,
      } as React.CSSProperties}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null) && event.relatedTarget !== open.anchor) onBlurOut();
      }}
    >
      <p className={styles.name} data-kind={tooltip.kind} style={{ color: tooltip.color }}>
        {open.shiny && <span className={styles.shinyMark}>Shiny </span>}
        {tooltip.name}
      </p>
      {open.shiny?.tracker && (
        <div className={styles.shinyTracker}>
          <p>Tracks {open.shiny.tracker}</p>
          {shinyTrackerDescription(open.shiny.tracker) && (
            <p className={styles.shinyTrackerNote}>{shinyTrackerDescription(open.shiny.tracker)}</p>
          )}
        </div>
      )}
      {tooltip.kind === 'aspect'
        ? <AspectBody tooltip={tooltip} tier={tier} onTier={onTier} />
        : tooltip.blocks.map((block, index) => <WynnText key={index} lines={block} className={styles.block} />)}
      {open.price !== undefined && <MarketBlock price={open.price} wantsUnid={tooltip.kind === 'item'} />}
    </div>
  );
}

function AspectBody({ tooltip, tier, onTier }: { tooltip: AspectTooltip; tier: number; onTier: (tier: number) => void }) {
  const count = tooltip.tiers.length;
  const selected = tooltip.tiers.find((entry) => entry.tier === Math.min(tier, count)) ?? tooltip.tiers[0];
  const numeral = (value: number) => ROMAN[value - 1] ?? String(value);

  return (
    <>
      {selected && (
        <>
          <button
            type="button"
            className={styles.aspectTier}
            onClick={() => onTier(selected.tier >= count ? 1 : selected.tier + 1)}
            aria-label={`Tier ${selected.tier} of ${count}, needs ${selected.threshold}. Show the next tier.`}
            disabled={count < 2}
          >
            Tier {numeral(selected.tier)} / {numeral(count)} [{selected.threshold}]
            {selected.tier === count && <span className={styles.aspectMax}> [MAX]</span>}
          </button>
          {count > 1 && <p className={styles.aspectHint} aria-hidden="true">Click to change tier</p>}
          <WynnText key={selected.tier} lines={selected.lines} className={`${styles.block} ${styles.tierBody}`} />
        </>
      )}
      {tooltip.classReq && (
        <p className={styles.classReq}>Class Req: <span>{tooltip.classReq}</span></p>
      )}
    </>
  );
}

function MarketBlock({ price, wantsUnid }: { price: MarketPrice | null; wantsUnid: boolean }) {
  if (!price) return <p className={styles.market}>No recent Wynnventory listings.</p>;
  const rows: [string, number | null][] = wantsUnid
    ? [['Lowest unid', price.unidLowest], ['Average unid', price.unidAverage], ['Lowest any roll', price.lowest]]
    : [['Lowest offer', price.lowest], ['Average', price.average]];
  return (
    <dl className={styles.market}>
      {rows.filter(([, value]) => value !== null).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatEmeralds(value!)}</dd>
        </div>
      ))}
    </dl>
  );
}
