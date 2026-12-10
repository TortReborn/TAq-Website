"use client";

import {
  GAMBIT_RESET_HOUR_UTC,
  LOOT_RESET_HOUR_UTC,
  LOOT_RESET_WEEKDAY_UTC,
  RAID_RESET_HOUR_UTC,
  RAID_RESET_WEEKDAY_UTC,
  nextDailyReset,
  nextWeeklyReset,
} from '@/lib/lootpool-reset';
import type { LootMode } from './LootModeSwitch';
import { useNow } from './useNow';
import styles from './reset.module.css';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function countdownParts(ms: number): [string, string][] {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  const parts: [string, string][] = [];
  if (days > 0) parts.push([String(days), 'd']);
  if (days > 0 || hours > 0) parts.push([days > 0 ? pad(hours) : String(hours), 'h']);
  parts.push([pad(minutes), 'm'], [pad(seconds), 's']);
  return parts;
}

export function Countdown({ target, now, className }: { target: number; now: number | null; className?: string }) {
  if (now === null) {
    return <span className={`${styles.countdown} ${className ?? ''}`} aria-hidden="true">&nbsp;</span>;
  }
  return (
    <span className={`${styles.countdown} ${className ?? ''}`}>
      {countdownParts(target - now).map(([value, unit]) => (
        <span key={unit} className={styles.part}>
          {value}<span className={styles.unit}>{unit}</span>
        </span>
      ))}
    </span>
  );
}

const localTime = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function gambitTarget(resetsAt: number | undefined, now: number | null): number {
  if (resetsAt && (now === null || resetsAt > now)) return resetsAt;
  return nextDailyReset(GAMBIT_RESET_HOUR_UTC, new Date(now ?? 0)).getTime();
}

export default function ResetPanel({ mode }: { mode: LootMode }) {
  const now = useNow();
  const reference = new Date(now ?? 0);
  const target = mode === 'lootruns'
    ? nextWeeklyReset(LOOT_RESET_WEEKDAY_UTC, LOOT_RESET_HOUR_UTC, reference).getTime()
    : nextWeeklyReset(RAID_RESET_WEEKDAY_UTC, RAID_RESET_HOUR_UTC, reference).getTime();
  const progress = now === null ? 0 : Math.min(1, Math.max(0, 1 - (target - now) / WEEK_MS));
  const label = mode === 'lootruns' ? 'Camps reset in' : 'Aspects reset in';

  return (
    <div className={styles.panel}>
      <div className={styles.weekly}>
        <span className={styles.label}>{label}</span>
        <Countdown target={target} now={now} className={styles.main} />
        <div
          className={styles.track}
          role="progressbar"
          aria-label="Time elapsed since the last weekly reset"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <span className={styles.fill} style={{ transform: `scaleX(${progress})` }} />
        </div>
        <span className={styles.when} suppressHydrationWarning>
          {now === null ? ' ' : `${localTime.format(target)} your time`}
        </span>
      </div>
    </div>
  );
}
