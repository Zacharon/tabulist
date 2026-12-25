import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDb, type DbHandle } from './client';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate';

/** Set by vitest.temp-dir.ts, which moves the temporary folder for the length of a run. */
export const TEMPLATE_DIR_ENV = 'TABULIST_TEST_TEMPLATE_DIR';

/** The folder that keeps migrated templates between test runs. An empty variable counts as unset. */
export function templateDir(): string {
  return resolve(process.env[TEMPLATE_DIR_ENV] || join(tmpdir(), 'tabulist-test-db'));
}

/**
 * Where the migrated template for these exact migrations lives. The name is a hash of every
 * migration file and the PGlite version, so a changed migration can never load an old template.
 */
export function templatePath(migrations: string = MIGRATIONS_FOLDER): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(createRequire(import.meta.url).resolve('@electric-sql/pglite')));
  const files = readdirSync(migrations, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) {
    hash.update(`\0${file.slice(migrations.length)}\0`);
    hash.update(readFileSync(file));
  }
  return join(templateDir(), `${hash.digest('hex').slice(0, 32)}.tar`);
}

let template: string | undefined;

/**
 * Tests only: a new in-memory PGlite with every migration applied. The first caller runs the
 * migrations and saves the result; later callers, in any test process, load that copy, which
 * takes about a sixth of the time. Each handle is its own database.
 */
export async function migratedDb(): Promise<DbHandle> {
  template ??= templatePath();
  if (existsSync(template)) return createDb({ kind: 'pglite', archive: template });

  const handle = createDb({ kind: 'pglite' });
  await runMigrations(handle);
  if (handle.kind !== 'pglite') return handle;
  const bytes = Buffer.from(await (await handle.client.dumpDataDir('none')).arrayBuffer());
  // Rename is atomic, so a parallel test process never reads half a file.
  const partial = `${template}.${randomUUID()}`;
  mkdirSync(join(template, '..'), { recursive: true });
  writeFileSync(partial, bytes);
  try {
    renameSync(partial, template);
  } catch (error) {
    // Windows refuses to replace a file that another process has open: theirs is identical.
    if (!existsSync(template)) throw error;
  }
  return handle;
}
