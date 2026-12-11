"use client";

import { CSSProperties, KeyboardEvent, useState } from 'react';
import type { LootChestItem, LootChestPool } from '@/lib/lootpool-chests';
import {
  BANNERS,
  CHEST_SCREENS,
  GUI,
  SLOT_PITCH,
  TIER_TABS,
  type ChestKind,
  iconSrc,
  itemKindLabel,
  itemTextColor,
  shortPoolName,
} from '../loot-display';
import styles from './chests.module.css';

type LootChestProps = {
  kind: ChestKind;
  pool: LootChestPool | null;
  active: boolean;
  iconScale: number;
  loading?: boolean;
};

export default function LootChest({ kind, pool, active, iconScale, loading = false }: LootChestProps) {
  const screen = CHEST_SCREENS[kind];
  const slotsPerPage = screen.columns * screen.rows;
  const items = pool?.items ?? [];
  const pageCount = Math.max(1, Math.ceil(items.length / slotsPerPage));
  const [page, setPage] = useState(0);
  const [focusedSlot, setFocusedSlot] = useState(0);
  const [inspectedSlot, setInspectedSlot] = useState<number | null>(null);
  const [wasActive, setWasActive] = useState(active);

  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setPage(0);
      setFocusedSlot(0);
      setInspectedSlot(null);
    }
  }

  const currentPage = Math.min(page, pageCount - 1);
  const pageItems = items.slice(currentPage * slotsPerPage, (currentPage + 1) * slotsPerPage);
  const banner = pool ? BANNERS[pool.name] : undefined;
  const poolLabel = pool ? shortPoolName(pool.name) : 'Loading';
  const inspectedItem = inspectedSlot !== null ? pageItems[inspectedSlot] : undefined;

  const changePage = (delta: number) => {
    const next = Math.min(pageCount - 1, Math.max(0, currentPage + delta));
    if (next === currentPage) return;
    setPage(next);
    setFocusedSlot(0);
    setInspectedSlot(null);
  };

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -screen.columns,
      ArrowDown: screen.columns,
    };
    let next: number | null = null;
    if (event.key in moves) next = focusedSlot + moves[event.key];
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = pageItems.length - 1;
    if (event.key === 'Escape') {
      setInspectedSlot(null);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (next < 0 || next >= pageItems.length) return;
    setFocusedSlot(next);
    setInspectedSlot(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-slot="${next}"]`)?.focus();
  };

  return (
    <div className={styles.chestCard} data-kind={kind}>
      <div
        className={styles.chest}
        style={{
          '--tex-w': screen.width,
          '--tex-h': screen.height,
          backgroundImage: `url(${screen.src})`,
        } as CSSProperties}
      >
        <div
          className={styles.banner}
          style={{ '--banner-top': screen.bannerTop + (banner?.offsetY ?? 0) } as CSSProperties}
        >
          {banner ? (
            <img
              src={banner.src}
              alt={pool?.name ?? ''}
              width={banner.width}
              height={banner.height}
              style={{ '--tex-w': banner.width, '--tex-h': banner.height } as CSSProperties}
            />
          ) : (
            <span className={styles.bannerFallback}>{pool?.name}</span>
          )}
        </div>

        {loading && (
          <div className={styles.slotShimmer} aria-hidden="true">
            {Array.from({ length: slotsPerPage }, (_, index) => (
              <span key={index} style={slotPosition(index, screen)} />
            ))}
          </div>
        )}

        {active && pool && (
          <div
            key={`${pool.name}-${currentPage}`}
            className={styles.slots}
            role="list"
            aria-label={`${pool.name}, page ${currentPage + 1} of ${pageCount}`}
            onKeyDown={moveFocus}
            onMouseLeave={() => setInspectedSlot(null)}
          >
            {pageItems.map((item, index) => (
              <LootSlot
                key={`${item.name}-${index}`}
                item={item}
                index={index}
                iconScale={iconScale}
                focusable={index === focusedSlot}
                style={slotPosition(index, screen)}
                onInspect={() => {
                  setFocusedSlot(index);
                  setInspectedSlot(index);
                }}
                onBlur={() => setInspectedSlot((current) => (current === index ? null : current))}
              />
            ))}
          </div>
        )}

        {active && pool && items.length === 0 && (
          <p className={styles.emptyChest}>Nothing is listed for {poolLabel} this week.</p>
        )}

        {active && inspectedItem && inspectedSlot !== null && (
          <LootTooltip item={inspectedItem} slot={inspectedSlot} columns={screen.columns} style={slotPosition(inspectedSlot, screen)} />
        )}
      </div>

      <div className={styles.pager} aria-hidden={!active || pageCount < 2}>
        {active && pageCount > 1 && (
          <>
            <PixelNavButton direction="left" label="Previous page" disabled={currentPage === 0} onClick={() => changePage(-1)} />
            <span className={styles.pageLabel} aria-live="polite">
              {currentPage + 1} / {pageCount}
            </span>
            <PixelNavButton direction="right" label="Next page" disabled={currentPage === pageCount - 1} onClick={() => changePage(1)} />
          </>
        )}
      </div>
    </div>
  );
}

function slotPosition(index: number, screen: { slotX: number; slotY: number; columns: number }): CSSProperties {
  const column = index % screen.columns;
  const row = Math.floor(index / screen.columns);
  return {
    '--slot-x': screen.slotX - 1 + column * SLOT_PITCH,
    '--slot-y': screen.slotY - 1 + row * SLOT_PITCH,
    '--slot-i': index,
  } as CSSProperties;
}

function LootSlot({
  item,
  index,
  iconScale,
  focusable,
  style,
  onInspect,
  onBlur,
}: {
  item: LootChestItem;
  index: number;
  iconScale: number;
  focusable: boolean;
  style: CSSProperties;
  onInspect: () => void;
  onBlur: () => void;
}) {
  const tab = item.tier ? TIER_TABS[item.tier]?.tab : undefined;
  const label = [
    item.amount > 1 ? `${item.amount} ×` : null,
    item.shiny ? `Shiny ${item.name}` : item.name,
    itemKindLabel(item),
    item.shinyTracker ? `tracks ${item.shinyTracker}` : null,
  ].filter(Boolean).join(', ');

  return (
    <div
      role="listitem"
      tabIndex={focusable ? 0 : -1}
      data-slot={index}
      aria-label={label}
      className={styles.slot}
      style={style}
      onMouseEnter={onInspect}
      onFocus={onInspect}
      onBlur={onBlur}
      onClick={onInspect}
    >
      <span className={styles.slotItem}>
        {tab && <span className={styles.tierTab} style={{ backgroundImage: `url(${tab})` }} />}
        {item.icon ? (
          <img className={styles.itemIcon} src={iconSrc(item.icon, iconScale)} alt="" width={16 * iconScale} height={16 * iconScale} draggable={false} />
        ) : (
          <span className={styles.missingIcon} style={{ color: itemTextColor(item) }}>{item.name.charAt(0)}</span>
        )}
        {item.shiny && <span className={styles.shiny} style={{ backgroundImage: `url(${GUI.shiny.src})` }} />}
        {item.amount > 1 && <span className={styles.amount}>{item.amount}</span>}
      </span>
    </div>
  );
}

function LootTooltip({ item, slot, columns, style }: { item: LootChestItem; slot: number; columns: number; style: CSSProperties }) {
  const flip = slot % columns >= Math.ceil(columns / 2);
  return (
    <div className={styles.tooltip} data-flip={flip} style={style} role="presentation">
      <p className={styles.tooltipName} style={{ color: item.shiny ? '#ffd84a' : itemTextColor(item) }}>
        {item.shiny && <span className={styles.tooltipShinyMark}>Shiny </span>}
        {item.name}
      </p>
      <p className={styles.tooltipMeta} style={{ color: itemTextColor(item) }}>{itemKindLabel(item)}</p>
      {item.shinyTracker && <p className={styles.tooltipLine}>Tracks {item.shinyTracker}</p>}
      {item.amount > 1 && <p className={styles.tooltipLine}>Stack of {item.amount}</p>}
    </div>
  );
}

export function PixelNavButton({
  direction,
  label,
  disabled = false,
  onClick,
  className,
}: {
  direction: 'left' | 'right';
  label: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={[styles.navButton, className].filter(Boolean).join(' ')}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        '--nav-up': `url(${GUI.nav.src})`,
        '--nav-down': `url(${GUI['nav-press'].src})`,
        '--nav-off': `url(${GUI['nav-disabled'].src})`,
        '--arrow': `url(${GUI[`arrow-${direction}`].src})`,
      } as CSSProperties}
    />
  );
}
