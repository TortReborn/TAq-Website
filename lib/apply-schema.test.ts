import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { applySchema } from './apply-schema';

const STATEMENTS = [
  'CREATE TABLE IF NOT EXISTS probe (id INT)',
  'CREATE INDEX IF NOT EXISTS probe_score_idx ON probe (score)',
  `ALTER TABLE probe ADD COLUMN IF NOT EXISTS score INT NOT NULL DEFAULT 0`,
  `ALTER TABLE Probe ADD COLUMN IF NOT EXISTS Label TEXT`,
];

function fakePool(present: string[]) {
  const query = vi.fn(async (_sql: string, params?: unknown[]) => {
    if (params) return { rows: present.map(key => ({ key })) };
    return { rows: [] };
  });
  return { pool: { query } as unknown as Pool, query };
}

describe('applySchema', () => {
  it('looks up every column and index in one query', async () => {
    const { pool, query } = fakePool([]);
    await applySchema(pool, STATEMENTS);
    expect(query.mock.calls[0][1]).toEqual([['probe', 'probe'], ['score', 'label'], ['probe_score_idx']]);
  });

  it('runs only the statements whose target is missing', async () => {
    const { pool, query } = fakePool(['index:probe_score_idx', 'column:probe.score']);
    await applySchema(pool, STATEMENTS);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toBe([STATEMENTS[0], STATEMENTS[3]].join(';\n'));
  });

  it('sends no DDL when every target exists and nothing else is listed', async () => {
    const { pool, query } = fakePool(['index:probe_score_idx', 'column:probe.score', 'column:probe.label']);
    await applySchema(pool, STATEMENTS.slice(1));
    expect(query).toHaveBeenCalledTimes(1);
  });
});
