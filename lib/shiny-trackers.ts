const TRACKER_DESCRIPTIONS: Record<string, string> = {
  'Mobs Killed': 'Counts every mob its owner kills.',
  'Raids Won': 'Counts every raid its owner completes.',
  'Chests Opened': 'Counts every loot chest its owner opens.',
  'Wars Won': 'Counts every guild war its owner wins.',
  'Players Killed': 'Counts every player its owner kills in PvP.',
  'Dungeons Won': 'Counts every dungeon its owner completes.',
  Deaths: 'Counts every time its owner dies.',
  'Lootruns Completed': 'Counts every lootrun its owner finishes.',
  'Boss Altars Won': 'Counts every boss altar its owner beats.',
  'Guild Raids Won': 'Counts every guild raid its owner completes.',
  'World Events Won': 'Counts every world event its owner completes.',
  'Major World Events Won': 'Counts every major world event its owner completes.',
};

export function shinyTrackerDescription(tracker: string): string | null {
  return TRACKER_DESCRIPTIONS[tracker.trim()] ?? null;
}
