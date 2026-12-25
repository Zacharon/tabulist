import { verifyManifest } from '../backup/archive';
import { verifyRawManifest } from '../backup/raw';
import type { Store } from '../backup/storage';
import type { Observation } from './assess';

type Archives = Pick<
  Observation,
  'backupTakenAt' | 'backupAuthenticated' | 'rawBackupTakenAt' | 'rawBackupAuthenticated'
>;

/** When the archive was taken, or null when it cannot be read, verified or found whole. */
async function takenAt(check: () => Promise<string>): Promise<string | null> {
  try {
    return await check();
  } catch {
    /* Never include storage errors or credentials in public drafts. */
    return null;
  }
}

/** Judges the two archives one by one: a bad one says nothing about the other. */
export async function readArchives(open: () => Promise<Store>, secret: string): Promise<Archives> {
  const backupTakenAt = await takenAt(async () => {
    const store = await open();
    const latest = verifyManifest(await store.json('latest.json'), secret);
    for (const file of Object.values(latest.files)) {
      if ((await store.size(file.key)) !== file.bytes)
        throw new Error('archive object is missing or truncated');
    }
    return latest.takenAt;
  });
  const rawBackupTakenAt = await takenAt(async () => {
    const store = await open();
    const raw = verifyRawManifest(await store.json('latest-raw.json'), secret);
    for (const file of [raw.files[0], raw.files.at(-1)]) {
      if (file && (await store.size(file.key)) !== file.encryptedBytes)
        throw new Error('raw archive object missing');
    }
    return raw.takenAt;
  });
  return {
    backupTakenAt,
    backupAuthenticated: backupTakenAt !== null,
    rawBackupTakenAt,
    rawBackupAuthenticated: rawBackupTakenAt !== null,
  };
}
