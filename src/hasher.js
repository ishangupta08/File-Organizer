// Finds exact duplicates: files of the same size are fingerprinted (SHA-256); equal fingerprints
// are the same file. Also home of `pool`, which runs a few file jobs at once.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { why } from './why.js';

// The SHA-256 fingerprint of a file, read as a stream (big files never sit in memory).
export function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p)
      .on('error', reject)
      .on('data', d => h.update(d))
      .on('end', () => resolve(h.digest('hex')));
  });
}

// Runs `worker(item)` over `items` with at most `limit` running at once.
export async function pool(items, limit, worker) {
  let next = 0;
  // One worker: keeps taking the next item until none are left.
  const run = async () => {
    while (next < items.length) await worker(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

// Marks exact duplicates: sets file.hash on candidates and file.dupOf = keeper.id on copies.
export async function findExactDuplicates(files, { onProgress = () => {}, onError = () => {} } = {}) {
  const bySize = new Map();
  for (const f of files) {
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  const candidates = [...bySize.values()].filter(g => g.length > 1).flat();
  const total = candidates.length;
  let done = 0;
  onProgress({ done, total });

  await pool(candidates, 4, async f => {
    try {
      f.hash = await sha256File(f.path);
    } catch (e) {
      onError({ fileId: f.id, message: `Couldn't check ${f.path} for duplicates: ${why(e)}. It wasn't checked for duplicates.` });
    }
    onProgress({ done: ++done, total, path: f.path });
  });

  const byHash = new Map();
  for (const f of candidates) {
    if (!f.hash) continue;
    const key = `${f.size}:${f.hash}`;
    if (!byHash.has(key)) byHash.set(key, []);
    byHash.get(key).push(f);
  }
  let count = 0;
  for (const group of byHash.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.mtimeMs - b.mtimeMs || a.path.length - b.path.length);
    const keeper = group[0];
    for (const f of group.slice(1)) {
      f.dupOf = keeper.id;
      count++;
    }
  }
  return count;
}
