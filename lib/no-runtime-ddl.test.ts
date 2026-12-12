/**
 * Runtime code must not run table-locking DDL unguarded.
 *
 * ALTER TABLE takes ACCESS EXCLUSIVE and CREATE INDEX takes SHARE before
 * Postgres checks IF NOT EXISTS, so a no-op statement on a busy table still
 * queues behind long reads and stalls every query after it, the nightly
 * pg_dump included (TAQ-247). Idempotent schema setup goes through
 * applySchema() (lib/apply-schema.ts). The other accepted forms are a DO block
 * that checks the catalog first, or code that only reaches the DDL when the
 * table is missing, marked with a `// ddl-guarded: <why>` comment above it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const SCAN_DIRS = ['lib', 'app', 'workers'];
const DDL = /\b(ALTER TABLE|CREATE (?:UNIQUE )?INDEX|DROP (?:TABLE|INDEX)|LOCK TABLE|TRUNCATE|REINDEX|VACUUM|CLUSTER)\b/g;
const MARKER_REACH_LINES = 15;

function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ');
}

/** Comments replaced by spaces, so offsets and line numbers still line up. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/gm, (m, lead: string) => lead + blank(m.slice(lead.length)));
}

/** [start, end) of each applySchema( ... ) call, by paren matching. */
function applySchemaSpans(code: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const m of code.matchAll(/\bapplySchema\s*\(/g)) {
    let depth = 0;
    for (let i = m.index! + m[0].length - 1; i < code.length; i++) {
      if (code[i] === '(') depth++;
      else if (code[i] === ')' && --depth === 0) {
        spans.push([m.index!, i + 1]);
        break;
      }
    }
  }
  return spans;
}

/** DO $$ ... $$ blocks that test the catalog before acting. */
function guardedDoSpans(code: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const m of code.matchAll(/\bDO\s+\$\$([\s\S]*?)\$\$/g)) {
    if (/\bIF\s+(NOT\s+)?EXISTS\s*\(/i.test(m[1])) spans.push([m.index!, m.index! + m[0].length]);
  }
  return spans;
}

export function offendersIn(source: string): number[] {
  const markerLines = source
    .split('\n')
    .flatMap((line, i) => (/\/\/\s*ddl-guarded:\s*\S/.test(line) ? [i + 1] : []));
  const code = stripComments(source);
  const allowed = [...applySchemaSpans(code), ...guardedDoSpans(code)];
  const lineOf = (offset: number) => code.slice(0, offset).split('\n').length;

  const lines: number[] = [];
  for (const m of code.matchAll(DDL)) {
    const at = m.index!;
    if (allowed.some(([s, e]) => at >= s && at < e)) continue;
    const line = lineOf(at);
    if (markerLines.some(ml => line > ml && line - ml <= MARKER_REACH_LINES)) continue;
    lines.push(line);
  }
  return lines;
}

function* runtimeFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'node_modules' && !name.startsWith('.')) yield* runtimeFiles(path);
    } else if (/\.(ts|tsx|js|mjs)$/.test(name) && !/\.test\.|\.spec\./.test(name)) {
      yield path;
    }
  }
}

describe('runtime DDL guard', () => {
  it('finds no unguarded table-locking DDL in runtime code', () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      let files: string[];
      try {
        files = [...runtimeFiles(join(ROOT, dir))];
      } catch {
        continue;
      }
      for (const file of files) {
        for (const line of offendersIn(readFileSync(file, 'utf8'))) {
          offenders.push(`${relative(ROOT, file)}:${line}`);
        }
      }
    }
    expect(offenders, 'route schema statements through applySchema() (lib/apply-schema.ts)').toEqual([]);
  });

  it('catches the patterns it exists for', () => {
    expect(offendersIn("await pool.query(`ALTER TABLE t ADD COLUMN IF NOT EXISTS c INT`);")).toEqual([1]);
    expect(offendersIn('await pool.query(`\n  CREATE TABLE IF NOT EXISTS t (id INT);\n  CREATE INDEX IF NOT EXISTS i ON t (id);\n`);')).toEqual([3]);
    expect(offendersIn('await pool.query(`DO $$ BEGIN ALTER TABLE t ADD COLUMN c INT; END $$;`);')).toEqual([1]);
  });

  it('accepts the guarded forms', () => {
    expect(offendersIn("await applySchema(pool, [\n  `ALTER TABLE t ADD COLUMN IF NOT EXISTS c INT`,\n]);")).toEqual([]);
    expect(offendersIn("pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1) THEN CREATE INDEX i ON t (c); END IF; END $$;`)")).toEqual([]);
    expect(offendersIn('// ddl-guarded: only runs when the table is missing\nawait pool.query(`CREATE INDEX IF NOT EXISTS i ON t (c)`);')).toEqual([]);
    expect(offendersIn('// CREATE INDEX in a comment\nconst label = truncate(name, 16);')).toEqual([]);
  });
});
