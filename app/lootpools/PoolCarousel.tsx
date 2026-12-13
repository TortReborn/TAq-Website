"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import type { WeeklyPool } from '@/lib/lootpool-weekly';
import { GUI, shortPoolName } from './loot-display';
import PoolCard, { type PriceMap } from './PoolCard';
import styles from './lootpools.module.css';

const MIN_CARD_WIDTH = 300;
const GAP_PX = 16;
const SWIPE_PX = 48;
const WHEEL_COOLDOWN_MS = 420;

const mod = (value: number, size: number) => ((value % size) + size) % size;

function useViewportWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const navStyle = {
  '--nav-up': `url(${GUI.nav.src})`,
  '--nav-down': `url(${GUI['nav-press'].src})`,
  '--nav-off': `url(${GUI['nav-disabled'].src})`,
} as CSSProperties;

function NavButton({ direction, disabled, onClick }: { direction: 'left' | 'right'; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={styles.navButton}
      aria-label={direction === 'left' ? 'Previous pool' : 'Next pool'}
      disabled={disabled}
      onClick={onClick}
      style={{ ...navStyle, '--arrow': `url(${GUI[`arrow-${direction}`].src})` } as CSSProperties}
    />
  );
}

export default function PoolCarousel({ pools, prices, label }: { pools: WeeklyPool[]; prices: PriceMap; label: string }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const width = useViewportWidth(viewportRef);
  const count = pools.length;
  const fit = Math.max(1, Math.min(3, Math.floor((width + GAP_PX) / (MIN_CARD_WIDTH + GAP_PX))));
  const visible = Math.min(fit, Math.max(1, count));
  const loops = count > visible;
  const [rawPosition, setPosition] = useState(0);
  const position = loops ? rawPosition : 0;
  const step = width > 0 ? (width + GAP_PX) / visible : 0;
  const cardWidth = Math.max(0, step - GAP_PX);
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastWheel = useRef(0);

  const move = useCallback((delta: number) => {
    if (loops) setPosition((current) => current + delta);
  }, [loops]);

  const inView = (index: number) => {
    if (!loops) return true;
    return mod(index - position, count) < visible;
  };

  const reveal = (index: number) => {
    if (inView(index)) return;
    const forward = mod(index - (position + visible - 1), count);
    const backward = mod(position - index, count);
    move(forward <= backward ? forward : -backward);
  };

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !loops) return;
    const first = strip.querySelector<HTMLElement>(`[data-index="${mod(position, count)}"]`);
    if (!first) return;
    const left = first.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + first.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 8), behavior: 'smooth' });
    }
  }, [position, count, loops]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return;
    pointer.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointer.current;
    pointer.current = null;
    if (!origin || origin.id !== event.pointerId) return;
    const dx = event.clientX - origin.x;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - origin.y) * 1.4) move(dx < 0 ? 1 : -1);
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaX) < 24 || Math.abs(event.deltaX) < Math.abs(event.deltaY)) return;
    const now = performance.now();
    if (now - lastWheel.current < WHEEL_COOLDOWN_MS) return;
    lastWheel.current = now;
    move(event.deltaX > 0 ? 1 : -1);
  };

  const onStripKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1);
  };

  const slots: number[] = [];
  if (loops) {
    for (let slot = position - visible; slot < position + 2 * visible; slot++) slots.push(slot);
  } else {
    for (let slot = 0; slot < count; slot++) slots.push(slot);
  }

  return (
    <section className={styles.carousel} data-page-enter="after" aria-roledescription="carousel" aria-label={label}>
      <div className={styles.carouselBar}>
        <NavButton direction="left" disabled={!loops} onClick={() => move(-1)} />
        <div ref={stripRef} className={styles.strip} onKeyDown={onStripKey}>
          {pools.map((pool, index) => (
            <button
              key={pool.name}
              type="button"
              data-index={index}
              className={styles.stripButton}
              data-in-view={inView(index)}
              aria-current={inView(index) ? 'true' : undefined}
              onClick={() => reveal(index)}
            >
              {shortPoolName(pool.name)}
            </button>
          ))}
        </div>
        <NavButton direction="right" disabled={!loops} onClick={() => move(1)} />
      </div>

      <div
        ref={viewportRef}
        className={styles.viewport}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { pointer.current = null; }}
        onWheel={onWheel}
      >
        <div
          className={styles.track}
          data-ready={width > 0}
          style={{ transform: `translate3d(${-position * step}px, 0, 0)` }}
        >
          {slots.map((slot) => {
            const index = mod(slot, count);
            const shown = !loops || (slot >= position && slot < position + visible);
            return (
              <div
                key={slot}
                className={styles.slide}
                style={{ width: cardWidth, transform: `translate3d(${slot * step}px, 0, 0)` }}
                inert={!shown}
                aria-hidden={!shown}
              >
                <PoolCard pool={pools[index]} prices={prices} position={index + 1} total={count} />
              </div>
            );
          })}
        </div>
      </div>
      <p className={styles.srOnly} aria-live="polite">
        Showing {Array.from({ length: visible }, (_, offset) => shortPoolName(pools[mod(position + offset, count)].name)).join(', ')}
      </p>
    </section>
  );
}
