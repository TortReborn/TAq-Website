"use client";

import { CSSProperties, KeyboardEvent } from 'react';
import { GUI } from './loot-display';
import styles from './shell.module.css';

export type LootMode = 'lootruns' | 'raids';

const MODES: { mode: LootMode; label: string; icon: string }[] = [
  { mode: 'lootruns', label: 'Lootruns', icon: '/images/icons/lootrun-sigil.png' },
  { mode: 'raids', label: 'Raids', icon: '/images/icons/raid.png' },
];

const textures = {
  '--switch-idle': `url(${GUI['switch-idle'].src})`,
  '--switch-hover': `url(${GUI['switch-hover'].src})`,
  '--switch-active': `url(${GUI['switch-active'].src})`,
} as CSSProperties;

export default function LootModeSwitch({ value, onChange }: { value: LootMode; onChange: (mode: LootMode) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = MODES[(MODES.findIndex((entry) => entry.mode === value) + 1) % MODES.length].mode;
    onChange(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-mode="${next}"]`)?.focus();
  };

  return (
    <div className={styles.modeSwitch} role="tablist" aria-label="Lootpool type" style={textures} onKeyDown={onKeyDown}>
      {MODES.map(({ mode, label, icon }) => {
        const selected = mode === value;
        return (
          <button
            key={mode}
            type="button"
            role="tab"
            id={`lootpools-tab-${mode}`}
            aria-controls={`lootpools-panel-${mode}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            data-mode={mode}
            className={styles.modeButton}
            onClick={() => onChange(mode)}
          >
            <img src={icon} alt="" width={24} height={24} />
            {label}
          </button>
        );
      })}
    </div>
  );
}
