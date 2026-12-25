import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { signManifest } from '../../../scripts/backup/archive';
import { archiveRaw } from '../../../scripts/backup/raw';
import { createStore, type Store } from '../../../scripts/backup/storage';
import { readArchives } from '../../../scripts/monitor/archives';

/** The monitor judges the database archive and the raw-snapshot archive separately. */
const secret = 'synthetic-local-fixture-'.repeat(2);
const DATABASE_TAKEN = '2026-10-01T03:00:00.000Z';
let folder: string;
let store: Store;
let rawTaken: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'civic-archives-test-'));
  store = await createStore({ BACKUP_LOCAL_DIR: join(folder, 'archive') });
  await mkdir(join(folder, 'raw'));
  await writeFile(join(folder, 'raw', 'votes.csv'), 'person,vote\nfictional,Yea\n');
  rawTaken = (await archiveRaw({ root: join(folder, 'raw'), secret, store })).takenAt;

  const id = 'civic-ledger-20261001T030000000Z-1234abcd';
  const file = (kind: string) => ({
    key: `daily/${id}.${kind}.enc`,
    bytes: 100,
    sha256: 'a'.repeat(64),
  });
  const files = { dump: file('dump'), record: file('record') };
  await put(files.dump.key, 'x'.repeat(100));
  await put(files.record.key, 'x'.repeat(100));
  const manifest = signManifest(
    {
      version: 2,
      id,
      takenAt: DATABASE_TAKEN,
      recordDate: '2026-10-01',
      sourceIdentitySha256: 'b'.repeat(64),
      files,
      cipher: 'aes-256-gcm+scrypt',
    },
    secret,
  );
  await put('latest.json', JSON.stringify(manifest));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function put(key: string, content: string) {
  const path = join(folder, 'object');
  await writeFile(path, content);
  await store.put(path, key);
}

const read = () => readArchives(async () => store, secret);
const goodDatabase = { backupTakenAt: DATABASE_TAKEN, backupAuthenticated: true };
const badDatabase = { backupTakenAt: null, backupAuthenticated: false };
const goodRaw = () => ({ rawBackupTakenAt: rawTaken, rawBackupAuthenticated: true });
const badRaw = { rawBackupTakenAt: null, rawBackupAuthenticated: false };

it('accepts both archives when both are sound', async () => {
  expect(await read()).toEqual({ ...goodDatabase, ...goodRaw() });
});

it('still reads the raw archive when the database archive is unusable', async () => {
  await put('latest.json', '{}');
  expect(await read()).toEqual({ ...badDatabase, ...goodRaw() });
});

it('still accepts the database archive when the raw archive is unusable', async () => {
  await put('latest-raw.json', '{}');
  expect(await read()).toEqual({ ...goodDatabase, ...badRaw });
});

it('accepts neither when the store cannot be opened', async () => {
  const closed = () => Promise.reject(new Error('no store'));
  expect(await readArchives(closed, secret)).toEqual({ ...badDatabase, ...badRaw });
});
