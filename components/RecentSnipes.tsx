"use client";

import { useEffect, useState } from "react";
import type { RecentSnipe } from "@/lib/recent-snipes";

const captureTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

function isDrysnipe(snipe: RecentSnipe) {
  return snipe.connectionsTotal > 0 && snipe.connectionsHeld === snipe.connectionsTotal;
}

export default function RecentSnipes({ onJump }: { onJump: (snipe: RecentSnipe) => void }) {
  const [snipes, setSnipes] = useState<RecentSnipe[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [dryOnly, setDryOnly] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/map-history/snipes', { signal })
      .then(async response => {
        if (!response.ok) throw new Error('Snipes unavailable');
        const { snipes } = await response.json();
        if (!signal.aborted) setSnipes(snipes);
      })
      .catch(() => {
        if (!signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);

  if (error) return (
    <div className="map-snipes-status">
      <p role="status">Could not load recent snipes.</p>
      <button type="button" className="map-sidebar-tab" onClick={() => {
        setError(false);
        setAttempt(attempt + 1);
      }}>Retry</button>
    </div>
  );
  if (!snipes) return <p className="map-snipes-status" role="status">Loading recent snipes…</p>;

  const visible = snipes.filter(snipe => snipe.territory !== 'Toxic Drip' && (!dryOnly || isDrysnipe(snipe)));
  return (
    <>
      <label className="map-snipes-filter">
        <input type="checkbox" checked={dryOnly} onChange={event => setDryOnly(event.target.checked)} />
        Drysnipe only
      </label>
      {visible.length ? (
        <ul className="map-snipes-list">
          {visible.map(snipe => (
            <li key={`${snipe.territory}:${snipe.capturedAt}:${snipe.attacker}`}>
              <button type="button" className="map-snipe" onClick={() => onJump(snipe)}>
                <strong>{snipe.territory}</strong>
                <span>Attacker: {snipe.attackerPrefix || snipe.attacker}</span>
                <span>Defender: {snipe.defenderPrefix || snipe.defender}</span>
                <span className="map-snipe-details">
                  <span>{snipe.connectionsHeld}/{snipe.connectionsTotal} conns{isDrysnipe(snipe) && ' Drysnipe'}</span>
                  <time dateTime={snipe.capturedAt}>{captureTime.format(new Date(snipe.capturedAt))}</time>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="map-snipes-status" role="status">{dryOnly ? 'No recent drysnipes.' : 'No recent snipes.'}</p>}
    </>
  );
}
