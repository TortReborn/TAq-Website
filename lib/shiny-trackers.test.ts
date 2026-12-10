import { describe, expect, it } from 'vitest';
import { shinyTrackerDescription } from './shiny-trackers';

describe('shinyTrackerDescription', () => {
  it('describes known trackers and skips unknown ones', () => {
    expect(shinyTrackerDescription('Deaths')).toBe('Counts every time its owner dies.');
    expect(shinyTrackerDescription('Fish Caught')).toBeNull();
  });
});
