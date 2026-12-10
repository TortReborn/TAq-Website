"use client";

import { memo, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import Image from 'next/image';
import type { WeeklyEntry, WeeklyPool } from '@/lib/lootpool-weekly';
import { formatEmeralds, priceKey, type MarketPrice } from '@/lib/wynnventory-prices';
import { BANNERS, GUI } from './loot-display';
import { useLootTooltip, useTooltipOpen } from './LootTooltip';
import styles from './lootpools.module.css';

export type PriceMap = Record<string, MarketPrice | null> | null;

function entryPrice(entry: WeeklyEntry, prices: PriceMap): MarketPrice | null | undefined {
  if (!entry.priced) return undefined;
  if (!prices) return undefined;
  return prices[priceKey(entry.name, !!entry.shiny)] ?? null;
}

function useEntryHandlers(id: string, entry: WeeklyEntry, price: MarketPrice | null | undefined) {
  const tooltip = useLootTooltip();
  const payload = (anchor: HTMLElement) => ({
    id,
    tooltip: entry.tooltip,
    anchor,
    shiny: entry.shiny,
    price: entry.priced ? price ?? null : undefined,
  });

  const open = useTooltipOpen(id);
  return {
    open,
    handlers: {
      onBlur: (event: FocusEvent<HTMLButtonElement>) => {
        if (tooltip.isOpen(id) && !document.getElementById('loot-tooltip')?.contains(event.relatedTarget as Node | null)) tooltip.hide();
      },
      onClick: (event: MouseEvent<HTMLButtonElement>) => tooltip.toggle(payload(event.currentTarget)),
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (tooltip.isOpen(id) && tooltip.stepTier(event.key === 'ArrowRight' ? 1 : -1)) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}

function Sprite({ src, size }: { src: string | null; size: number }) {
  if (!src) return <span className={styles.iconMissing} />;
  return <Image src={src} alt="" width={size} height={size} sizes={`${size}px`} className={styles.sprite} />;
}

function StackCount({ amount }: { amount: number }) {
  return amount > 1 ? <span className={styles.stack} aria-label={`${amount} in the pool`}>{amount}</span> : null;
}

function PriceLine({ price }: { price: MarketPrice | null | undefined }) {
  if (price === undefined) return <span className={styles.priceLoading} aria-hidden="true" />;
  if (!price || price.unidLowest === null) {
    return <span className={styles.priceMissing}>No unid listings</span>;
  }
  return (
    <span className={styles.price}>
      <span className={styles.priceLow}>{formatEmeralds(price.unidLowest)}</span>
      {price.unidAverage !== null && <span className={styles.priceAvg}>avg {formatEmeralds(price.unidAverage)}</span>}
    </span>
  );
}

function EntryRow({ poolName, entry, prices }: { poolName: string; entry: WeeklyEntry; prices: PriceMap }) {
  const price = entryPrice(entry, prices);
  const { open, handlers } = useEntryHandlers(`${poolName}:${entry.name}`, entry, price);

  return (
    <li>
      <button
        type="button"
        className={styles.row}
        data-open={open}
        data-shiny={!!entry.shiny}
        data-priced={entry.priced}
        aria-describedby={open ? 'loot-tooltip' : undefined}
        style={{ '--tier-color': entry.color } as CSSProperties}
        {...handlers}
      >
        <span className={styles.icon}>
          <Sprite src={entry.icon} size={32} />
          {entry.shiny && <span className={styles.shiny} style={{ backgroundImage: `url(${GUI.shiny.src})` }} />}
          <StackCount amount={entry.amount} />
        </span>
        <span className={styles.rowText}>
          <span className={styles.rowName}>
            {entry.shiny && <span className={styles.shinyTag}>Shiny </span>}
            {entry.name}
          </span>
          {entry.priced && <PriceLine price={price} />}
        </span>
      </button>
    </li>
  );
}

function ExtraChip({ poolName, entry, prices }: { poolName: string; entry: WeeklyEntry; prices: PriceMap }) {
  const price = entryPrice(entry, prices);
  const { open, handlers } = useEntryHandlers(`${poolName}:extra:${entry.name}`, entry, price);
  return (
    <li>
      <button type="button" className={styles.chip} data-open={open} aria-describedby={open ? 'loot-tooltip' : undefined} {...handlers}>
        <span className={styles.chipIcon}>
          <Sprite src={entry.icon} size={24} />
          <StackCount amount={entry.amount} />
        </span>
        <span className={styles.chipText}>
          <span>{entry.name}</span>
          {price && price.lowest !== null && <span className={styles.chipPrice}>{formatEmeralds(price.lowest)}</span>}
        </span>
      </button>
    </li>
  );
}

function PoolCard({ pool, prices, position, total }: { pool: WeeklyPool; prices: PriceMap; position: number; total: number }) {
  const headingId = `pool-${pool.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const banner = pool.emblem ? null : BANNERS[pool.name];

  return (
    <article className={styles.card} aria-labelledby={headingId} aria-roledescription="slide">
      <header className={styles.cardHeader}>
        {banner ? (
          <h2 id={headingId} className={styles.banner}>
            <img src={banner.src} alt="" width={banner.width * 2} height={banner.height * 2} />
            <span className={styles.srOnly}>{pool.name}</span>
          </h2>
        ) : (
          <div className={styles.emblemTitle}>
            {pool.emblem && <Image src={pool.emblem} alt="" width={64} height={64} sizes="64px" className={styles.emblem} />}
            <h2 id={headingId}>{pool.name}</h2>
          </div>
        )}
        <p className={styles.srOnly}>{position} of {total}</p>
      </header>

      {pool.entries.length > 0 ? (
        <ul className={styles.rows}>
          {pool.entries.map((entry) => <EntryRow key={entry.name} poolName={pool.name} entry={entry} prices={prices} />)}
        </ul>
      ) : (
        <p className={styles.empty}>Nothing listed for this pool yet.</p>
      )}

      {pool.extras.length > 0 && (
        <ul className={styles.extras} aria-label="Also in this pool">
          {pool.extras.map((entry) => <ExtraChip key={entry.name} poolName={pool.name} entry={entry} prices={prices} />)}
        </ul>
      )}
    </article>
  );
}

export default memo(PoolCard);
