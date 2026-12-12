import type { Pool } from 'pg';

const ADD_COLUMN = /^\s*ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+(\w+)\b/i;
const CREATE_INDEX = /^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+(\w+)\b/i;

/** The object a statement would create, or null when it must always run. */
function target(stmt: string): string | null {
  const col = ADD_COLUMN.exec(stmt);
  if (col) return `column:${col[1].toLowerCase()}.${col[2].toLowerCase()}`;
  const idx = CREATE_INDEX.exec(stmt);
  if (idx) return `index:${idx[1].toLowerCase()}`;
  return null;
}

/**
 * Runs idempotent schema statements, skipping ADD COLUMN / CREATE INDEX
 * statements whose column or index already exists.
 *
 * IF NOT EXISTS does not make DDL cheap: ADD COLUMN takes ACCESS EXCLUSIVE and
 * CREATE INDEX takes SHARE on the table before Postgres notices there is
 * nothing to do. Behind any long reader that lock queues, and every query on
 * the table then queues behind it, the nightly pg_dump included. One lookup
 * decides which statements are still needed, so a warm database takes no
 * table locks at all.
 */
export async function applySchema(pool: Pool, statements: string[]): Promise<void> {
  const columns: Array<[string, string]> = [];
  const indexes: string[] = [];
  for (const stmt of statements) {
    const key = target(stmt);
    if (key?.startsWith('column:')) {
      const [table, column] = key.slice('column:'.length).split('.');
      columns.push([table, column]);
    } else if (key?.startsWith('index:')) {
      indexes.push(key.slice('index:'.length));
    }
  }

  const { rows } = await pool.query<{ key: string }>(
    `SELECT 'column:' || t.tbl || '.' || t.col AS key
       FROM unnest($1::text[], $2::text[]) AS t(tbl, col)
       JOIN pg_attribute a
         ON a.attrelid = to_regclass(t.tbl) AND a.attname = t.col AND NOT a.attisdropped
     UNION ALL
     SELECT 'index:' || n FROM unnest($3::text[]) AS n WHERE to_regclass(n) IS NOT NULL`,
    [columns.map(c => c[0]), columns.map(c => c[1]), indexes],
  );
  const present = new Set(rows.map((r: { key: string }) => r.key));

  const pending = statements.filter(stmt => {
    const key = target(stmt);
    return key === null || !present.has(key);
  });
  if (pending.length > 0) await pool.query(pending.join(';\n'));
}
