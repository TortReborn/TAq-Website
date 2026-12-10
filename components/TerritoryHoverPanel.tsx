"use client";

import { memo } from "react";
import TerritoryProduction from "@/components/TerritoryProduction";
import type { Territory } from "@/lib/utils";
import TerritoryTreasury from "@/components/TerritoryTreasury";
import type { TerritoryVerboseData } from "@/lib/connection-calculator";
import { getRatingDisplay } from "@/lib/tower-stats";

function TerritoryHoverPanel({ name, territory, verboseData, history }: {
  name: string;
  territory: Territory;
  verboseData?: TerritoryVerboseData | null;
  history: boolean;
}) {
  const acquired = Date.parse(territory.acquired);
  const timeHeld = !history && Number.isFinite(acquired) ? Math.max(0, (Date.now() - acquired) / 1000) : undefined;
  const defense = history ? null : getRatingDisplay(territory.defences);

  return (
    <div role="tooltip" data-testid="territory-tooltip" style={{
      width: 'min(252px, calc(100vw - 2rem))',
      padding: '0.6rem 0.75rem',
      background: 'var(--bg-card-solid)',
      color: 'var(--text-primary)',
      border: '1px solid var(--border-color)',
      borderRadius: '0.5rem',
      boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
      overflowWrap: 'anywhere',
    }}>
      <strong style={{ display: 'block' }}>{name}</strong>
      <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginBottom: '0.35rem' }}>
        {territory.guild.name || 'Unclaimed'}{territory.guild.prefix && ` [${territory.guild.prefix}]`}
      </div>
      <TerritoryProduction territory={territory} verboseData={verboseData} history={history} producingOnly />
      <div style={{ fontSize: '0.8rem' }}>
        <TerritoryTreasury rating={history ? undefined : territory.treasury} timeHeld={timeHeld} />
      </div>
      <div style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>
        <span style={{ color: 'var(--text-secondary)' }}>Defense</span>{' '}
        {defense ? <strong className="map-defense-rating" data-tier={defense.tier}>{defense.tier}</strong> : 'Unavailable'}
      </div>
    </div>
  );
}

export default memo(TerritoryHoverPanel);
