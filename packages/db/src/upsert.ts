import { getTableColumns, type SQL, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Db } from './client';

/**
 * `set` clause for `onConflictDoUpdate` that overwrites every column except the
 * surrogate `id` with the incoming row, making natural-key upserts idempotent.
 */
export function conflictUpdateSet(table: PgTable): Record<string, SQL> {
  const set: Record<string, SQL> = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (key !== 'id') set[key] = sql.raw(`excluded."${column.name}"`);
  }
  return set;
}

/**
 * `rows` as a row source, sent as one JSON parameter. A bulk load through `values (...)` binds one
 * parameter per cell, and building and parsing those costs more than storing the rows. The order
 * of `rows` is kept. `columns` maps each column name to its Postgres type.
 */
export function jsonRows(
  rows: readonly Record<string, unknown>[],
  columns: Record<string, string>,
): SQL {
  const types = Object.entries(columns).map(([name, type]) => `"${name}" ${type}`);
  const json = JSON.stringify(rows, finite);
  return sql`json_to_recordset(${json}::json) as r(${sql.raw(types.join(', '))})`;
}

/** JSON writes NaN and Infinity as null, which would store a bad number as "not on file". */
function finite(key: string, value: unknown): unknown {
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new Error(`${key} is not a finite number: ${value}`);
  return value;
}

/**
 * The natural-key upsert of `insert().values().onConflictDoUpdate({ set: conflictUpdateSet() })`
 * for the large tables, with the rows sent as `jsonRows`. Every column except `id` must be given:
 * a missing one would be stored as null, not as its default.
 */
export async function bulkUpsert<T extends PgTable>(
  db: Db,
  table: T,
  rows: readonly T['$inferInsert'][],
  key: readonly PgColumn[],
): Promise<void> {
  if (rows.length === 0) return;
  const columns = Object.entries(getTableColumns(table)).filter(([field]) => field !== 'id');
  const records = rows.map((row) => {
    const record: Record<string, unknown> = {};
    for (const [field, column] of columns) {
      const value = (row as Record<string, unknown>)[field];
      if (value === undefined) throw new Error(`bulkUpsert: a row has no ${column.name}`);
      record[column.name] = value === null ? null : column.mapToDriverValue(value);
    }
    return record;
  });
  const names = columns.map(([, column]) => `"${column.name}"`);
  await db.execute(sql`insert into ${table} (${sql.raw(names.join(', '))})
    select * from ${jsonRows(records, Object.fromEntries(columns.map(([, c]) => [c.name, c.getSQLType()])))}
    on conflict (${sql.raw(key.map((c) => `"${c.name}"`).join(', '))})
    do update set ${sql.raw(names.map((n) => `${n} = excluded.${n}`).join(', '))}`);
}
