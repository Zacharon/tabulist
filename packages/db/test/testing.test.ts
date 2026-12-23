import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db, type DbHandle } from '../src';
import { MIGRATIONS_FOLDER, runMigrations } from '../src/migrate';
import { migratedDb, templatePath } from '../src/testing';

const all = async (db: Db, query: string) =>
  ((await db.execute(sql.raw(query))) as unknown as { rows: unknown[] }).rows;

describe('migratedDb', () => {
  const open: DbHandle[] = [];
  let fresh: DbHandle;
  let copy: DbHandle;

  beforeAll(async () => {
    fresh = createDb({ kind: 'pglite' });
    await runMigrations(fresh);
    await (await migratedDb()).close(); // The template exists from here on.
    copy = await migratedDb();
    open.push(fresh, copy);
  });
  afterAll(async () => {
    for (const handle of open) await handle.close();
  });

  it('matches a database that ran the migrations itself', async () => {
    for (const query of [
      `select table_schema, table_name, column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema not in ('pg_catalog', 'information_schema') order by 1, 2, 3`,
      `select schemaname, indexname, indexdef from pg_indexes
        where schemaname not in ('pg_catalog') order by 1, 2`,
      `select conname, pg_get_constraintdef(oid) as def from pg_constraint order by 1, 2`,
      'select hash from drizzle.__drizzle_migrations order by id',
      'show timezone',
    ]) {
      const expected = await all(fresh.db, query);
      expect(expected.length).toBeGreaterThan(0);
      expect(await all(copy.db, query)).toEqual(expected);
    }
  });

  it('gives each caller its own database', async () => {
    const other = await migratedDb();
    open.push(other);
    await other.db.execute(sql`create table only_here (id int)`);
    const query = `select 1 from information_schema.tables where table_name = 'only_here'`;
    expect(await all(other.db, query)).toHaveLength(1);
    expect(await all(copy.db, query)).toHaveLength(0);
  });

  it('uses a new template when a migration changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'civic-migrations-'));
    cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
    const before = templatePath(dir);
    expect(before).toBe(templatePath());
    writeFileSync(join(dir, '9999_extra.sql'), 'select 1;');
    expect(templatePath(dir)).not.toBe(before);
  });
});
