// Usage: node test/verify.js <src> <dest> [--copy] [--layout=first[-second]] [--after-undo]
// Checks every fixture file is accounted for, byte-for-byte, using test\fixture-manifest.json.
// --copy: the run copied, so the source must be untouched and the destination hold the copies.
// --layout: which folder layout the run used (default type).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { categorize } from '../src/categories.js';
import { monthFolder } from '../src/planner.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const afterUndo = args.includes('--after-undo');
const copy = args.includes('--copy');
// --layout=first[-second], e.g. type, year-month, place-year.
const layout = (args.find(a => a.startsWith('--layout=')) || '--layout=type').slice(9);
const [first, second = ''] = layout.split('-');
const typeFirst = first === 'type';
const [src, dest] = args.filter(a => !a.startsWith('--')).map(a => path.resolve(a));
if (!src || !dest) {
  console.error('Usage: node test/verify.js <src> <dest> [--copy] [--layout=…] [--after-undo]');
  process.exit(2);
}

const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'fixture-manifest.json'), 'utf8')).files;
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const failures = [];
const fail = m => failures.push(m);

// All files under dir, as paths relative to dir. Skips `_organizer` at the top of dest.
function walk(dir, skipTop = null) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) { if (!(rel === '' && e.name === skipTop)) stack.push(r); } else out.push(r);
    }
  }
  return out;
}

const count = (map, k) => map.set(k, (map.get(k) || 0) + 1);
const binOf = rel => categorize(path.basename(rel), path.dirname(rel))?.bin;
const sortable = m => m.role !== 'ignored' && m.role !== 'hidden';

// After a copy: every original file must still be there, unchanged.
function sourceUntouched() {
  for (const m of manifest) {
    const p = path.join(src, m.path);
    if (!fs.existsSync(p)) fail(`Missing in source: ${m.path}`);
    else if (sha(p) !== m.sha256) fail(`Content changed: ${m.path}`);
  }
  const known = new Set(manifest.map(m => m.path.toLowerCase()));
  for (const r of walk(src)) if (!known.has(r.toLowerCase())) fail(`Unexpected file in source: ${r}`);
}

if (afterUndo) {
  sourceUntouched();
  const left = fs.existsSync(dest) ? fs.readdirSync(dest) : [];
  for (const n of left) if (n !== '_organizer') fail(`Destination still contains: ${n}`);
} else {
  const srcFiles = walk(src);
  const destFiles = walk(dest, '_organizer');
  const destHash = new Map(destFiles.map(r => [r, sha(path.join(dest, r))]));

  // Every sortable manifest file present exactly once in dest (copy) or across src + dest (move).
  const want = new Map(), have = new Map();
  for (const m of manifest) if (copy ? sortable(m) : true) count(want, m.sha256);
  if (!copy) for (const r of srcFiles) count(have, sha(path.join(src, r)));
  for (const h of destHash.values()) count(have, h);
  for (const [h, n] of want) if (have.get(h) !== n) fail(`Hash ${h.slice(0, 12)}… expected ${n}×, found ${have.get(h) || 0}×`);
  for (const [h, n] of have) if (!want.has(h)) fail(`Unknown file content ${h.slice(0, 12)}… (${n}×)`);

  if (copy) sourceUntouched();
  else {
    for (const m of manifest.filter(m => !sortable(m))) {
      const p = path.join(src, m.path);
      if (!fs.existsSync(p) || sha(p) !== m.sha256) fail(`Should have stayed in place: ${m.path}`);
    }
    // Nothing categorized left in source (hidden folders excepted).
    for (const r of srcFiles) {
      if (r.split(path.sep).some(s => s.startsWith('.'))) continue;
      if (binOf(r)) fail(`Still in source: ${r}`);
    }
  }

  // Where each file must be, worked out from the fixture's own record of each file (type from its
  // name, year/month/place as planted). Copies: <type of original>\Duplicates when type comes first,
  // else a top Duplicates folder; look-alikes likewise. (Originals of look-alikes are role 'photo',
  // so this also proves the bigger photo was the one kept.)
  const dirsWith = h => [...destHash].filter(([, x]) => x === h).map(([r]) => path.dirname(r));
  const dupHashes = new Set(manifest.filter(m => m.role === 'dup').map(m => m.sha256));
  const levelOf = (m, l) => (l === 'type' ? binOf(m.path).split('/')
    : l === 'year' ? [String(m.year)]
      : l === 'month' ? (m.month ? [monthFolder(m.month)] : null)
        : l === 'place' ? (m.place ? [m.place] : null) : []);
  // No place at the first level: filed by type instead. Unknown sub-folder value: left out.
  const kept = m => [...(levelOf(m, first) || (second === 'type' ? [] : levelOf(m, 'type'))),
    ...((second && levelOf(m, second)) || [])];
  for (const m of manifest.filter(sortable)) {
    const dirs = dirsWith(m.sha256);
    let want;
    if (m.role === 'dup') want = path.join(...(typeFirst ? binOf(m.of).split('/') : []), 'Duplicates');
    else if (m.role === 'similar') want = path.join(...(typeFirst ? ['Images', 'Photos'] : []), 'Look-alikes');
    else want = path.join(...kept(m));
    if (!dirs.includes(want)) fail(`${m.path} expected in ${want}, found in [${dirs.join(', ')}]`);
  }
  // Nothing but planted look-alikes grouped (flat images and unrelated photos never are).
  const similarHashes = new Set(manifest.filter(m => m.role === 'similar').map(m => m.sha256));
  for (const [r, h] of destHash) {
    if (/(^|\\)Look-alikes\\/.test(r) && !similarHashes.has(h)) fail(`Wrongly grouped as look-alike: ${r}`);
    if (/(^|\\)Duplicates\\/.test(r) && !dupHashes.has(h)) fail(`Wrongly set aside as duplicate: ${r}`);
  }
  // Both IMG_0001.jpg kept in the same folder, one renamed.
  const clash = destFiles.filter(r => /^IMG_0001( \(\d+\))?\.jpg$/i.test(path.basename(r)));
  if (clash.length !== 2 || path.dirname(clash[0]) !== path.dirname(clash[1])) {
    fail(`Expected 2 IMG_0001 files side by side, found [${clash.join(', ')}]`);
  }
}

if (failures.length) {
  console.log(`FAIL (${failures.length})`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('PASS');
