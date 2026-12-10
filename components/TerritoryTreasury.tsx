import { getRatingDisplay, getTreasuryTier } from "@/lib/tower-stats";
import type { TerritoryTreasury as Rating } from "@/lib/utils";

export default function TerritoryTreasury({ rating, timeHeld }: { rating?: Rating; timeHeld?: number }) {
  const live = getRatingDisplay(rating);
  const tier = live ?? (timeHeld === undefined ? null : getTreasuryTier(timeHeld));
  return (
    <>
      <span style={{ color: 'var(--text-secondary)' }}>Treasury</span>{' '}
      {tier ? (
        <strong className="map-rating" data-tier={tier.tier}>
          {tier.tier}
        </strong>
      ) : 'Unavailable'}
      {tier && !live && ' (estimated)'}
    </>
  );
}
