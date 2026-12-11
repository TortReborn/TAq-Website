"use client";

import Image from 'next/image';
import type { Gambit } from '@/lib/lootpool-weekly';
import { lineText } from '@/lib/wynn-text';
import { Countdown, gambitTarget } from './ResetPanel';
import { useNow } from './useNow';
import styles from './lootpools.module.css';

function description(gambit: Gambit): string {
  return gambit.lines.map(lineText).join(' ').replace(/\s+/g, ' ').trim();
}

export default function GambitPanel({ gambits, resetsAt }: { gambits: Gambit[]; resetsAt: number }) {
  const now = useNow();
  const columns = Math.max(1, Math.min(4, gambits.length));

  return (
    <section className={styles.gambits} aria-labelledby="gambits-heading">
      <header className={styles.gambitsHeader}>
        <h2 id="gambits-heading" className={styles.gambitsTitle}>Current Gambits</h2>
        <p className={styles.gambitsReset}>
          Gambits reset in <Countdown target={gambitTarget(resetsAt, now)} now={now} />
        </p>
      </header>
      {gambits.length > 0 ? (
        <ul className={styles.gambitList} style={{ '--gambit-columns': columns } as React.CSSProperties}>
          {gambits.map((gambit) => (
            <li key={gambit.name} className={styles.gambit}>
              <Image src="/images/raids/gambit.png" alt="" width={24} height={24} className={styles.gambitIcon} unoptimized />
              <div>
                <h3 className={styles.gambitName}>{gambit.name}</h3>
                <p className={styles.gambitText}>{description(gambit)}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.gambitsEmpty}>Couldn&apos;t load today&apos;s gambits. Check back in a few minutes.</p>
      )}
    </section>
  );
}
