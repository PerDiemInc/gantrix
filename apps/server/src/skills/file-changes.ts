import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', '.git', 'inputs']);
const MAX_ENTRIES = 5_000;
const STAT_CONCURRENCY = 32;
export type FileSnapshot = Map<string, string>;

/** Every file under a folder with its size and time, using parallel batched stat() calls. */
export async function snapshotFiles(root: string): Promise<FileSnapshot> {
  const paths: string[] = [];
  const queue = [''];
  while (queue.length && paths.length < MAX_ENTRIES) {
    const dir = queue.shift() ?? '';
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) queue.push(path);
      } else if (e.isFile()) {
        paths.push(path);
        if (paths.length >= MAX_ENTRIES) break;
      }
    }
  }
  const files: FileSnapshot = new Map();
  for (let i = 0; i < paths.length; i += STAT_CONCURRENCY) {
    const batch = paths.slice(i, i + STAT_CONCURRENCY);
    const stats = await Promise.all(
      batch.map((p) =>
        stat(join(root, p))
          .then((info) => [p, `${info.size}:${info.mtimeMs}`] as const)
          .catch(() => null),
      ),
    );
    for (const item of stats) {
      if (item) files.set(item[0], item[1]);
    }
  }
  return files;
}

/** Files that are new or different since the snapshot. */
export async function changedFiles(root: string, before: FileSnapshot): Promise<string[]> {
  const after = await snapshotFiles(root);
  return [...after].filter(([path, sig]) => before.get(path) !== sig).map(([path]) => path);
}
