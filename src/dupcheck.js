// "Find duplicates": looks across several folders and lists copies. Read-only: nothing is moved.
// Same bytes → the same file (picture and details alike: certain). Same pixels but different bytes →
// the same picture saved differently; then the details the photo carries (date taken, camera,
// location) decide: all the same → still sure; different → the user decides.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { scan } from './scanner.js';
import { findExactDuplicates, pool } from './hasher.js';
import { readMeta } from './exif.js';
import { categorize } from './categories.js';
import { isBlocked, isInside, samePath } from './safety.js';
import { why } from './why.js';
import { moveAll } from './mover.js';
import { undoLast, findLatestLog } from './undo.js';
import { stamp } from './job.js';
import { fileURLToPath } from 'node:url';

// Where extra copies were last moved aside, so "Put moved copies back" works after a restart too.
const LAST_ASIDE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'last-aside.json');
const lastAside = () => { try { return JSON.parse(fs.readFileSync(LAST_ASIDE, 'utf8')).aside || null; } catch { return null; } };
let moving = false;

// Can the last move aside still be undone?
export const canUndoAside = () => { const a = lastAside(); return !!(a && !moving && findLatestLog(a)); };

// Moves the chosen extra copies (file numbers of the last result) into `aside`. Moved, never deleted;
// each move is logged first in aside\_organizer, like a sort. Returns { moved: [{ i, to }], errors } or { error }.
export async function moveAside(aside, picks) {
  if (state.running || moving) return { error: 'Wait for the duplicate check to finish.' };
  if (!state.result) return { error: 'Check for duplicates first.' };
  if (typeof aside !== 'string' || !path.isAbsolute(aside)) return { error: 'Choose a folder for the extra copies.' };
  aside = path.resolve(aside);
  if (isBlocked(aside)) return { error: `${aside} is a whole drive or a Windows folder. Choose or make a folder inside it.` };
  const files = [...new Set(Array.isArray(picks) ? picks : [])].map(i => ({ i, f: state.result.files[i] }));
  if (!files.length || files.some(({ f }) => !f || f.movedTo || f.deleted)) return { error: 'Those copies are not in the list any more. Check again.' };
  try { fs.mkdirSync(aside, { recursive: true }); } catch (e) { return { error: `Couldn't make the folder: ${why(e)}.` }; }

  moving = true;
  try {
    // Names already in the folder, plus those handed out now: "party.jpg", "party (1).jpg", …
    let names;
    try { names = new Set(fs.readdirSync(aside).map(n => n.toLowerCase())); } catch { names = new Set(); }
    const plan = files.map(({ i, f }) => {
      const ext = path.extname(f.name), base = f.name.slice(0, f.name.length - ext.length);
      let name = f.name;
      for (let k = 1; names.has(name.toLowerCase()); k++) name = `${base} (${k})${ext}`;
      names.add(name.toLowerCase());
      return { i, id: i, path: f.path, target: path.join(aside, name), kind: f.kind, folderId: 0, card: '' };
    });
    const org = path.join(aside, '_organizer');
    fs.mkdirSync(org, { recursive: true });
    const log = path.join(org, `undo-${stamp()}.jsonl`);
    fs.writeFileSync(log, '');
    fs.writeFileSync(LAST_ASIDE, JSON.stringify({ aside }));
    const errors = [];
    await moveAll(plan, log, 'fast', { onError: e => errors.push(e.message) });
    const moved = plan.filter(p => p.moved).map(p => {
      state.result.files[p.i].movedTo = p.target;
      return { i: p.i, to: p.target };
    });
    return { moved, errors, aside };
  } finally { moving = false; }
}

// Sends the chosen extra copies (file numbers of the last result) to the Recycle Bin, where Windows
// can restore them. Only on fixed drives: USB and network drives have no Recycle Bin (a delete there
// is for good), so those copies are refused. Returns { deleted: [i], errors } or { error }.
// Windows' own "send to Recycle Bin" is reached through PowerShell. Paths go in as JSON in an
// environment variable (Unicode, unlike PowerShell's stdin); answers come back by number.
const RECYCLE = `Add-Type -AssemblyName Microsoft.VisualBasic
$paths = ConvertFrom-Json $env:FO_PATHS
$paths = @($paths) # (wrapping the call itself would make the whole list one item in PowerShell 5.1)
for ($k = 0; $k -lt $paths.Count; $k++) {
  $p = $paths[$k]
  try {
    if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($p)).DriveType -ne 'Fixed') { "NOBIN\`t$k"; continue }
    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
  } catch { "FAIL\`t$k" }
}`;
// Sends the chosen extra copies to the Recycle Bin (fixed drives only, never a group's last copy).
export async function recycle(picks) {
  if (state.running || moving) return { error: 'Wait for the duplicate check to finish.' };
  if (!state.result) return { error: 'Check for duplicates first.' };
  const files = [...new Set(Array.isArray(picks) ? picks : [])].map(i => ({ i, f: state.result.files[i] }));
  if (!files.length || files.some(({ f }) => !f || f.movedTo || f.deleted)) return { error: 'Those copies are not in the list any more. Check again.' };
  // Never the last copy of a group: each group keeps at least one file.
  const picked = new Set(files.map(x => x.i));
  for (const g of state.result.groups) {
    if (g.files.every(i => state.result.files[i].movedTo || state.result.files[i].deleted || picked.has(i))) {
      return { error: 'Each group must keep one copy. Choose which one to keep first.' };
    }
  }
  moving = true;
  try {
    const out = await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', RECYCLE], {
        windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, FO_PATHS: JSON.stringify(files.map(({ f }) => f.path)) },
      });
      let text = '';
      ps.stdout.on('data', d => { text += d; });
      ps.on('error', reject);
      ps.on('close', () => resolve(text));
    });
    const errors = [];
    for (const line of out.split(/\r?\n/)) {
      const [what, k] = line.split('\t');
      const p = files[+k]?.f.path;
      if (what === 'NOBIN') errors.push(`${p} is on a drive with no Recycle Bin (like a USB stick), so it was left. Move it aside instead.`);
      else if (what === 'FAIL') errors.push(`Couldn't delete ${p}: it may be open in another program.`);
    }
    const deleted = files.filter(({ f }) => !fs.existsSync(f.path)).map(({ i, f }) => { f.deleted = true; return i; });
    return { deleted, errors };
  } finally { moving = false; }
}

// Puts the last moved-aside copies back where they were. Returns { restored, failed }.
export async function undoAside() {
  const a = lastAside();
  if (!a || moving || state.running) return { error: 'There is nothing to put back.' };
  moving = true;
  try {
    const errors = [];
    const { restored, failed } = await undoLast(a, { onError: e => errors.push(e.message) });
    if (state.result) for (const f of state.result.files) if (f.movedTo && fs.existsSync(f.path)) f.movedTo = null;
    return { restored, failed, errors };
  } finally { moving = false; }
}

// What the page shows while checking: the step and why, the file being read now, the last few
// files, and running counts.
const state = {
  running: false, step: '', about: '', done: 0, total: 0, current: '', recent: [],
  found: { photo: 0, video: 0, document: 0 }, identical: 0, result: null, error: null,
};

// Starts a new step of the check: its name, why it is done, and how many items it has.
function step(name, about, total = 0) {
  Object.assign(state, { step: name, about, done: 0, total, current: '' });
}
// Notes the file being read now, for the "Reading now" and "Just checked" lists.
function working(p) {
  halt();
  if (!p) return; // progress ticks without a file
  state.current = p;
  state.recent.unshift(p);
  state.recent.length = Math.min(state.recent.length, 8);
}

// Set by stopDupCheck: the check ends at the next file. It only reads files, so nothing needs undoing.
let stopAsked = false;
const STOP = new Error('stopped by the user');
const halt = () => { if (stopAsked) throw STOP; };
// Asks the running check to stop. Returns an error text when nothing is running.
export function stopDupCheck() {
  if (!state.running) return 'Nothing is running.';
  stopAsked = true;
  return null;
}
// The end of a check that failed or was stopped: a stop is not an error to show.
const ended = e => { state.error = e === STOP ? null : `The check stopped: ${why(e)}.`; };

export const dupStatus = () => state;
export const isChecking = () => state.running || moving;

// A file of the last result (for its thumbnail or to show it in Explorer), or null.
export const dupFile = i => (state.result && state.result.files[i]) || null;

// Starts a check of `folders` in the background. Returns an error string or null.
export function startDupCheck(folders) {
  if (state.running) return 'A duplicate check is already running.';
  if (!Array.isArray(folders) || !folders.length) return 'Add at least one folder to check.';
  const roots = [];
  for (const raw of folders) {
    const p = path.resolve(String(raw));
    let st;
    try { st = fs.statSync(p); } catch { return `${p} isn't there any more. Remove it and add it again.`; }
    if (!st.isDirectory()) return `${p} is a file, not a folder.`;
    if (isBlocked(p)) return `${p} is a whole drive or a Windows folder, so it can't be checked. Choose a folder inside it.`;
    roots.push(p);
  }
  // A folder inside another chosen folder is already covered: checking it twice would pair every
  // file with itself.
  const unique = roots.filter((p, i) => !roots.some((q, j) => j !== i && isInside(p, q) && !(samePath(p, q) && j > i)));
  Object.assign(state, { running: true, recent: [], found: { photo: 0, video: 0, document: 0 }, identical: 0, result: null, error: null });
  step('Finding files', 'Looking through every folder (and the folders inside them) for photos, videos and documents.');
  stopAsked = false;
  run(unique).catch(ended).finally(() => { state.running = false; });
  return null;
}

// Pixels of the picture as shown (turned upright), as one fingerprint. Equal fingerprints mean the
// same picture even when the files' bytes (details, compression wrapper) differ.
async function pixelPrint(f) {
  const { data, info } = await sharp(await fs.promises.readFile(f.path), { failOn: 'none' })
    .rotate().raw().toBuffer({ resolveWithObject: true });
  return `${info.width}x${info.height}:${crypto.createHash('sha256').update(data).digest('hex')}`;
}

// A folder check: finds every file in the folders, then compares them.
async function run(roots) {
  // 1. Every photo, video and document in every folder.
  const files = [];
  for (const root of roots) {
    const { files: found } = await scan(root, null, {
      onFile: f => { state.done++; halt(); state.found[f.kind]++; working(f.path); },
    });
    for (const f of found) files.push(Object.assign(f, { id: files.length, root }));
  }
  await compare(files, roots, null); // null: a folder check, not a saved list
}

// Starts checking the files of a list saved earlier, in the background. Their copies are compared
// again (files may have changed since); files no longer there are counted, not shown.
export function startDupLoad(paths) {
  if (state.running) return 'A duplicate check is already running.';
  if (!Array.isArray(paths)) return 'That list has no files in it.';
  const list = [...new Map(paths.map(String).filter(p => path.isAbsolute(p)).map(p => [path.resolve(p).toLowerCase(), path.resolve(p)])).values()];
  if (!list.length) return "That list has no files in it. Choose a list saved with File Organizer's \"Save list\".";
  Object.assign(state, { running: true, recent: [], found: { photo: 0, video: 0, document: 0 }, identical: 0, result: null, error: null });
  step('Opening the saved list', 'Checking that each file in the list is still where it was.', list.length);
  stopAsked = false;
  load(list).catch(ended).finally(() => { state.running = false; });
  return null;
}

// A saved list: keeps the files that are still there (counting the rest), then compares them.
async function load(list) {
  const files = [];
  let missing = 0;
  for (const p of list) {
    working(p);
    const name = path.basename(p), cat = categorize(name);
    let st = null;
    try { st = await fs.promises.stat(p); } catch { /* moved or deleted since */ }
    if (cat && st && st.isFile()) {
      files.push({ id: files.length, path: p, name, size: st.size, mtimeMs: st.mtimeMs, ...cat, root: path.dirname(p) });
      state.found[cat.kind]++;
    } else missing++;
    state.done++; halt();
  }
  await compare(files, [...new Set(files.map(f => f.root.toLowerCase()))], missing);
}

// Steps 2–5 for a set of files: which are copies of each other, and everything about each copy.
// `missing`: how many files of a saved list weren't there (null for a folder check).
async function compare(files, roots, missing) {
  // 2. Identical files: same size and same SHA-256 fingerprint.
  step('Comparing files', 'Only files of exactly the same size can be identical, so just those are fingerprinted (every byte read) and compared.');
  await findExactDuplicates(files, { onProgress: p => { state.done = p.done; state.total = p.total; working(p.path); } });
  const byBytes = new Map();
  for (const f of files) {
    const key = f.hash ? `${f.size}:${f.hash}` : `single:${f.id}`;
    if (!byBytes.has(key)) byBytes.set(key, []);
    byBytes.get(key).push(f);
  }
  const versions = [...byBytes.values()]; // each: the copies of one exact file
  state.identical = versions.reduce((n, v) => n + v.length - 1, 0);

  // 3. Same picture saved differently: only pictures of the same size in pixels can match, so
  //    only those are decoded (a full decode is the slow part).
  const pics = versions.filter(v => v[0].kind === 'photo' && v[0].canThumb);
  step('Measuring pictures', "Reading each picture's size in pixels: only pictures of the same size can be the same picture.", pics.length);
  const bySize = new Map();
  await pool(pics, 4, async v => {
    working(v[0].path);
    try {
      const m = await sharp(v[0].path).metadata();
      const [w, h] = m.orientation >= 5 ? [m.height, m.width] : [m.width, m.height];
      v.forEach(f => Object.assign(f, { w, h }));
      const key = `${w}x${h}`;
      if (!bySize.has(key)) bySize.set(key, []);
      bySize.get(key).push(v);
    } catch { /* unreadable picture: only the exact check applies */ }
    state.done++; halt();
  });
  const byPixels = new Map();
  const candidates = [...bySize.values()].filter(list => list.length > 1).flat();
  step('Comparing pictures', 'Opening pictures of the same size and comparing them pixel by pixel, to find the same picture saved with different details.', candidates.length);
  await pool(candidates, 2, async v => { // 2 at a time: each full decode can take tens of MB
    working(v[0].path);
    try {
      const key = await pixelPrint(v[0]);
      if (!byPixels.has(key)) byPixels.set(key, []);
      byPixels.get(key).push(v);
    } catch { /* unreadable: skip */ }
    state.done++; halt();
  });

  // 4. Groups. A picture group joins several exact versions; a plain exact group has one version.
  const groups = [];
  const inPictureGroup = new Set();
  for (const vs of byPixels.values()) {
    if (vs.length < 2) continue;
    vs.forEach(v => inPictureGroup.add(v));
    groups.push({ kind: 'picture', files: vs.flat() });
  }
  for (const v of versions) if (v.length > 1 && !inPictureGroup.has(v)) groups.push({ kind: 'exact', files: v });

  // 5. Everything about every copy (shown to the user); for picture groups the details also
  //    decide how sure we are.
  const grouped = groups.flatMap(g => g.files);
  step('Reading details', 'Reading the properties of every copy: dates, camera, lens, location, pixels and more.', grouped.length);
  await pool(grouped, 8, async f => {
    working(f.path);
    const m = f.kind === 'photo' ? await readMeta(f) : {};
    f.taken = m.date ? m.date.text : null;
    f.camera = m.camera || null;
    f.place = m.gps ? `${m.gps.lat.toFixed(5)}, ${m.gps.lon.toFixed(5)}` : null;
    f.props = { ...(m.props || {}) };
    try { f.created = (await fs.promises.stat(f.path)).birthtimeMs; } catch { f.created = null; }
    if (f.canThumb) {
      try {
        const s = await sharp(f.path).metadata();
        Object.assign(f.props, { format: s.format, space: s.space, depth: s.depth, density: s.density, alpha: s.hasAlpha, orientation: s.orientation });
        if (!f.w) [f.w, f.h] = s.orientation >= 5 ? [s.height, s.width] : [s.width, s.height];
      } catch { /* unreadable picture: file properties only */ }
    }
    state.done++; halt();
  });
  for (const g of groups) {
    if (g.kind !== 'picture') continue;
    g.differs = [['taken', 'date taken'], ['camera', 'camera'], ['place', 'location']]
      .filter(([k]) => new Set(g.files.map(f => f[k])).size > 1).map(([, label]) => label);
    g.kind = g.differs.length ? 'ask' : 'same';
  }

  // Biggest savings first; "Your call" groups at the top so they aren't missed.
  const order = { ask: 0, same: 1, exact: 1 };
  groups.sort((a, b) => order[a.kind] - order[b.kind] || b.files[0].size * (b.files.length - 1) - a.files[0].size * (a.files.length - 1));
  const out = [];
  const index = new Map();
  for (const f of grouped) {
    index.set(f, out.length);
    out.push({
      path: f.path, name: f.name, root: f.root, size: f.size, created: f.created, modified: f.mtimeMs, kind: f.kind,
      taken: f.taken, camera: f.camera, place: f.place, w: f.w || null, h: f.h || null, thumb: !!f.canThumb,
      sha: f.hash || null, props: f.props,
    });
  }
  state.result = {
    id: Date.now(), // file numbers restart with each check; the page adds this to picture addresses
    roots, checked: files.length, fromList: missing != null, missing: missing || 0,
    groups: groups.map(g => ({ kind: g.kind, differs: g.differs || [], files: g.files.map(f => index.get(f)) })),
    files: out,
  };
}
