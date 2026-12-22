/**
 * Cloudflare's free plan takes 20,000 files a site, and refuses the whole upload above that.
 * `build.ts` stops there, so nothing over the limit is uploaded. Run on its own, this fails
 * earlier, at 18,000, while the site can still be uploaded. It is the last step of the daily
 * refresh: the new copy is already live, and the failed run tells the owner that room is short.
 *
 *   pnpm exec tsx scripts/static/file-room.ts
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_FILES = 20_000;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** The site had 16,942 files on 2026-12-22. A new member adds only a few, so 2,000 is early. */
export const LOW_ROOM_AT = 18_000;

export interface SavedFile {
  /** From the root of the site, with forward slashes. */
  path: string;
  bytes: number;
}

export function savedFiles(dist: string): SavedFile[] {
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = join(entry.parentPath, entry.name);
      return { path: relative(dist, file).replaceAll('\\', '/'), bytes: statSync(file).size };
    });
}

function groupOf(path: string): string {
  const parts = path.split('/');
  if (parts.length === 1) return 'single files';
  if (parts[0] === 'people') return parts.length === 2 ? 'member pages' : 'portraits';
  if (parts[0] === '_v') return 'filtered pages';
  // `data/v1/people/…` and `data/v1/races/…` grow apart from each other.
  return parts.slice(0, parts[0] === 'data' ? Math.min(3, parts.length - 1) : 1).join('/');
}

export interface Room {
  total: number;
  left: number;
  /** Largest first. */
  groups: [name: string, files: number][];
  /** Files Cloudflare would refuse for their size. */
  tooLarge: string[];
  state: 'ok' | 'low' | 'over';
}

export function fileRoom(files: SavedFile[]): Room {
  const counts = new Map<string, number>();
  for (const { path } of files) counts.set(groupOf(path), (counts.get(groupOf(path)) ?? 0) + 1);
  const total = files.length;
  return {
    total,
    left: MAX_FILES - total,
    groups: [...counts].sort((a, b) => b[1] - a[1]),
    tooLarge: files.filter((f) => f.bytes > MAX_FILE_BYTES).map((f) => f.path),
    state: total > MAX_FILES ? 'over' : total > LOW_ROOM_AT ? 'low' : 'ok',
  };
}

export const roomText = ({ total, left, groups }: Room) =>
  [
    `${total} of ${MAX_FILES} files, room for ${left} more:`,
    ...groups.map(([name, files]) => `  ${String(files).padStart(6)}  ${name}`),
  ].join('\n');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { root } = await import('../site/bundle');
  const room = fileRoom(savedFiles(join(root, 'apps/web/dist')));
  console.log(roomText(room));
  if (room.state !== 'ok') {
    console.error(
      `Over ${LOW_ROOM_AT} files. Save fewer before the site reaches ${MAX_FILES} and can no longer be updated (docs/DEPLOY_CLOUDFLARE_STATIC.md, "File limit").`,
    );
    process.exit(1);
  }
}
