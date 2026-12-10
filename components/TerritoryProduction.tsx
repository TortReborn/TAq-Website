import { currentGenerationByKey, fmtInt, type Territory } from "@/lib/utils";
import type { TerritoryVerboseData } from "@/lib/connection-calculator";
import { MAP_ICON_DIRECTORY, RESOURCE_COLORS } from "@/lib/territory-visuals";

const RESOURCES = [
  { type: 'emeralds', liveType: 'EMERALD', icon: 'emerald' },
  { type: 'ore', liveType: 'ORE', icon: 'ore' },
  { type: 'wood', liveType: 'WOOD', icon: 'wood' },
  { type: 'fish', liveType: 'FISH', icon: 'fish' },
  { type: 'crops', liveType: 'CROP', icon: 'crop' },
] as const;

export default function TerritoryProduction({ territory, verboseData, history, producingOnly = false }: {
  territory: Territory;
  verboseData?: TerritoryVerboseData | null;
  history: boolean;
  producingOnly?: boolean;
}) {
  const live = history ? undefined : territory.resources;
  const current = history ? null : currentGenerationByKey(territory);
  const rows = RESOURCES.flatMap(({ type, liveType, icon }) => {
    const base = live?.find(resource => resource.type === liveType)?.baseGeneration
      ?? Number(verboseData?.resources?.[type] ?? 0);
    const generation = current?.[type];
    const produces = producingOnly ? (generation ?? base) > 0 : base > 0 || (generation ?? 0) > 0;
    return produces ? [{ type, icon, base, generation }] : [];
  });
  const hasCurrent = rows.some(row => row.generation != null);
  if (!rows.length) return null;

  return (
    <table style={{ width: '100%', fontSize: '0.8rem', borderSpacing: '0 0.18rem', marginBottom: '0.5rem' }}>
      <thead style={{ textAlign: 'right', fontSize: '0.72rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
        <tr>
          <th scope="col" style={{ textAlign: 'left', fontWeight: 500 }}>Resource</th>
          <th scope="col" style={{ fontWeight: 500 }}>{history ? 'Map base /hr' : 'Base /hr'}</th>
          {hasCurrent && <th scope="col" style={{ fontWeight: 500, paddingLeft: '0.55rem' }}>Current /hr</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ type, icon, base, generation }) => (
          <tr key={type}>
            <th scope="row" className="map-resource-label" style={{ textAlign: 'left', fontWeight: 500, textTransform: 'capitalize', whiteSpace: 'nowrap', color: RESOURCE_COLORS[type] }}>
              <img src={`${MAP_ICON_DIRECTORY}/${icon}.png`} alt="" width={12} height={12}
                style={{ imageRendering: 'pixelated', verticalAlign: '-2px', marginRight: '0.35rem' }} />
              {type}
            </th>
            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtInt(base)}</td>
            {hasCurrent && <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
              {generation == null ? '—' : fmtInt(generation)}
            </td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
