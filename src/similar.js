// Finds look-alike photos (resized or re-saved versions of the same shot) by comparing a tiny
// 9×8 grey thumbnail of each. The best copy stays; the others go to Look-alikes.
import fs from 'node:fs';
import sharp from 'sharp';
import { pool } from './hasher.js';
import { why } from './why.js';

// Below this average neighbour difference (0–255) an image is too flat for its fingerprint to mean
// anything: whiteboards, plain sheets, dark frames. Measured on a real archive: median ≈ 25, flat ≈ 6–8.
const FLAT = 8;
// Low-detail images need a near-exact match. (Real false match seen at 11.5; a true re-save at 13.9.)
const LOW_DETAIL = 12;
const LOW_DETAIL_THRESHOLD = 3;

// How many bits are 1 (to count how many bits two picture prints differ in).
function popcount(n) {
  n = n - ((n >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

// 64-bit difference hash: compares each pixel with its right neighbour.
// Also returns `detail` (mean neighbour difference) and the pixel count for choosing the keeper.
async function dHash(p) {
  // Read into memory so sharp never holds the file open (Windows would refuse to move it).
  const input = await fs.promises.readFile(p);
  const { data } = await sharp(input, { failOn: 'none' })
    .rotate()
    .grayscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let hi = 0, lo = 0, diff = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const a = data[y * 9 + x], b = data[y * 9 + x + 1];
      diff += Math.abs(a - b);
      const bit = a > b ? 1 : 0;
      const i = y * 8 + x;
      if (i < 32) hi = (hi << 1 | bit) >>> 0; else lo = (lo << 1 | bit) >>> 0;
    }
  }
  const meta = await sharp(input, { failOn: 'none' }).metadata();
  return { hi, lo, detail: diff / 64, pixels: (meta.width || 0) * (meta.height || 0) };
}

// Groups look-alike photos. Sets file.similarGroup = N on the non-keepers of each group.
// Each group is built around its best photo, and every member must match that photo directly
// (no chains where A looks like B and B like C, but A not like C).
export async function findSimilar(files, threshold = 6, { onProgress = () => {}, onGroup = () => {}, onError = () => {} } = {}) {
  const photos = files.filter(f => f.kind === 'photo' && f.canFingerprint && f.dupOf == null);
  const total = photos.length;
  let done = 0;
  onProgress({ done, total });

  const prints = [];
  await pool(photos, 4, async f => {
    try {
      const h = await dHash(f.path);
      if (h.detail >= FLAT) prints.push({ file: f, ...h });
    } catch (e) {
      // Only the look-alike check is skipped; whether it moved is reported by the move itself.
      onError({ fileId: f.id, message: `Couldn't compare ${f.path} with other photos: ${e.code ? why(e) : 'it may be damaged or in an unusual format'}. It wasn't checked for look-alikes.` });
    }
    onProgress({ done: ++done, total });
  });

  // Best first: most pixels, then largest file, then scan order.
  prints.sort((a, b) => b.pixels - a.pixels || b.file.size - a.file.size || a.file.id - b.file.id);
  const taken = new Uint8Array(prints.length); // 1 = already in a group
  let group = 0;
  for (let i = 0; i < prints.length; i++) {
    // Compares every pair (slow for big folders), so let the server answer Stop and progress now and then.
    if (i % 256 === 0) await new Promise(setImmediate);
    if (taken[i]) continue;
    const k = prints[i];
    const extras = [];
    for (let j = i + 1; j < prints.length; j++) {
      if (taken[j]) continue;
      const m = prints[j];
      const limit = Math.min(k.detail, m.detail) < LOW_DETAIL ? LOW_DETAIL_THRESHOLD : threshold;
      if (popcount(k.hi ^ m.hi) + popcount(k.lo ^ m.lo) <= limit) {
        taken[j] = 1;
        extras.push(m.file);
      }
    }
    if (!extras.length) continue;
    taken[i] = 1;
    group++;
    for (const f of extras) {
      f.similarGroup = group;
      f.similarOf = k.file.id;
    }
    onGroup({ group, keeperId: k.file.id, memberIds: extras.map(f => f.id) });
  }
  return group;
}
