"use client";

import { CSSProperties, KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import type { LootChestPool } from '@/lib/lootpool-chests';
import LootChest, { PixelNavButton } from './LootChest';
import { CHEST_SCREENS, cardHeight, shortPoolName, type ChestKind } from '../loot-display';
import styles from './chests.module.css';

type LootCarouselProps = {
  kind: ChestKind;
  label: string;
  pools: LootChestPool[] | null;
  px: number;
  iconScale: number;
  loading: boolean;
};

const SWIPE_DISTANCE = 48;

function circularOffset(index: number, active: number, count: number): number {
  let offset = index - active;
  if (offset > count / 2) offset -= count;
  if (offset < -count / 2) offset += count;
  return offset;
}

export default function LootCarousel({ kind, label, pools, px, iconScale, loading }: LootCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const screen = CHEST_SCREENS[kind];
  const count = pools?.length ?? 0;
  const active = count ? Math.min(activeIndex, count - 1) : 0;

  useEffect(() => {
    const picker = pickerRef.current;
    const selected = picker?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!picker || !selected || picker.scrollWidth <= picker.clientWidth) return;
    picker.scrollTo({
      left: selected.offsetLeft - picker.clientWidth / 2 + selected.offsetWidth / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [active]);

  const rotate = (delta: number) => {
    if (count < 2) return;
    setActiveIndex((current) => (Math.min(current, count - 1) + delta + count) % count);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') rotate(-1);
    else if (event.key === 'ArrowRight') rotate(1);
    else return;
    event.preventDefault();
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return;
    swipeStart.current = { x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) rotate(dx < 0 ? 1 : -1);
  };

  const stageStyle = {
    '--px': px,
    '--card-w': screen.width,
    '--card-h': cardHeight(kind),
  } as CSSProperties;

  const activePool = pools?.[active];

  return (
    <div
      className={styles.carousel}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={stageStyle}
    >
      {pools && pools.length > 0 && (
        <div ref={pickerRef} className={styles.poolPicker} role="tablist" aria-label={`${label} picker`}>
          {pools.map((pool, index) => (
            <button
              key={pool.name}
              type="button"
              role="tab"
              aria-selected={index === active}
              title={pool.name}
              className={styles.poolPickerButton}
              onClick={() => setActiveIndex(index)}
            >
              {shortPoolName(pool.name)}
            </button>
          ))}
        </div>
      )}

      <div className={styles.carouselStage} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { swipeStart.current = null; }}>
        {!pools && (
          <div className={styles.carouselItem} data-offset="0" style={{ '--offset': 0 } as CSSProperties}>
            <LootChest kind={kind} pool={null} active={false} iconScale={iconScale} loading={loading} />
          </div>
        )}

        {pools?.map((pool, index) => {
          const offset = circularOffset(index, active, count);
          const isActive = offset === 0;
          return (
            <div
              key={pool.name}
              className={styles.carouselItem}
              data-offset={Math.max(-2, Math.min(2, offset))}
              style={{ '--offset': offset } as CSSProperties}
              aria-hidden={!isActive}
              inert={!isActive}
              onClick={isActive ? undefined : () => rotate(offset)}
            >
              <LootChest kind={kind} pool={pool} active={isActive} iconScale={iconScale} />
            </div>
          );
        })}

        {count > 1 && (
          <>
            <PixelNavButton direction="left" label={`Previous: ${shortPoolName(pools![(active - 1 + count) % count].name)}`} onClick={() => rotate(-1)} className={styles.carouselPrev} />
            <PixelNavButton direction="right" label={`Next: ${shortPoolName(pools![(active + 1) % count].name)}`} onClick={() => rotate(1)} className={styles.carouselNext} />
          </>
        )}
      </div>


      <p className={styles.srOnly} aria-live="polite">
        {activePool ? `${activePool.name}, ${activePool.items.length} rewards` : ''}
      </p>
    </div>
  );
}
