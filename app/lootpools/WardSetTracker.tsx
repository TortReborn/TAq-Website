"use client";

import Image from 'next/image';
import { wardSprite } from '@/lib/lootpool-sprites';
import { formatEmeralds, WARD_SET, type WardSetPrice } from '@/lib/wynnventory-prices';
import styles from './lootpools.module.css';

export default function WardSetTracker({ wardSet, loading }: { wardSet: WardSetPrice | null; loading: boolean }) {
  const wards = wardSet?.wards ?? WARD_SET.map((name) => ({ name, lowest: null }));

  return (
    <section className={styles.railPanel} aria-labelledby="ward-set-heading">
      <h2 id="ward-set-heading" className={styles.railTitle}>Full ward set</h2>
      <p className={styles.wardTotal} aria-live="polite">
        {wardSet ? formatEmeralds(wardSet.total) : loading ? <span className={styles.priceLoading} /> : 'Prices unavailable'}
      </p>
      <ul className={styles.wardList}>
        {wards.map((ward) => {
          const sprite = wardSprite(ward.name);
          return (
            <li key={ward.name} className={styles.wardRow} data-missing={wardSet !== null && ward.lowest === null}>
              {sprite && <Image src={sprite} alt="" width={24} height={24} sizes="24px" className={styles.sprite} />}
              <span className={styles.wardName}>{ward.name.replace(/ Ward$/, '')}</span>
              <span className={styles.wardPrice}>
                {ward.lowest !== null ? formatEmeralds(ward.lowest) : wardSet ? 'No listings' : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
