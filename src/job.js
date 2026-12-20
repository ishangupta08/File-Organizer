// One sort from start to end: find files → duplicates → look-alikes → plan → (wait for Start) →
// move or copy → tidy → list of changes. Also Undo, and the state the page asks about.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emit, throttle, resetState } from './events.js';
import { validate, isInside } from './safety.js';
import { scan } from './scanner.js';
import { findExactDuplicates } from './hasher.js';
import { findSimilar } from './similar.js';
import { plan, cardList, parseLayout, layoutNeeds } from './planner.js';
import { findYears } from './dates.js';
import { findPlaces } from './places.js';
import { moveAll, cleanEmptyFolders, appendLog } from './mover.js';
import { undoLast, findLatestLog, logMode } from './undo.js';
import { writeReport } from './report.js';
import { why } from './why.js';

const LAST_RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'last-run.json');

const job = {
  state: 'idle', // idle | running | ready (planned, waiting for Start) | done | undoing | error
  phase: null,
  source: null,
  dest: null,
  files: [],
  counts: newCounts(),
};

// Fresh counters for a new sort.
function newCounts() {
  return { found: 0, moved: 0, duplicates: 0, similar: 0, skipped: 0, errors: 0 };
}

// A date-time for file names: 20261128-142530.
export function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Moves the sort to its next step and tells the page.
function phase(name) {
  job.phase = name;
  emit('phase', { phase: name });
}

// What the page needs after a reload: state, step, counts, and whether Undo can run.
export function status() {
  const log = !isBusy() && lastDest() && findLatestLog(lastDest());
  return { state: job.state, phase: job.phase, counts: job.counts, canUndo: !!log, undoMode: log ? logMode(log) : null };
}

// The path of the last sort's list of changes, or null.
export function latestReport() {
  const dest = lastDest();
  if (!dest) return null;
  const dir = path.join(dest, '_organizer');
  try {
    const names = fs.readdirSync(dir).filter(n => /^report-\d{8}-\d{6}\.html$/.test(n)).sort();
    return names.length ? path.join(dir, names[names.length - 1]) : null;
  } catch { return null; }
}

// True while a sort is running, waiting at "Ready" or being undone (nothing else may start then).
export function isBusy() {
  return job.state === 'running' || job.state === 'undoing' || job.state === 'ready';
}

// While a planned sort waits for the go-ahead: resolves true (start) or false (cancel).
let decide = null;

// Set when the user quits (clicks the logo and says yes). Finding and checking end at the next
// file (STOP is thrown from the progress callbacks); moving and undoing end before the next file.
let stopAsked = false;
const STOP = new Error('stopped by the user');
const halt = () => { if (stopAsked) throw STOP; };

// Stops what is running: a sort at any step, or an Undo. Returns an error string or null.
export function stop() {
  if (job.state === 'ready' && decide) { decide(false); return null; }
  if (job.state !== 'running' && job.state !== 'undoing') return 'Nothing is running.';
  stopAsked = true;
  return null;
}

// After a stop: back to idle, tell the page, and forget the run's live state.
function stopped() {
  stopAsked = false;
  job.state = 'idle';
  emit('stopped', {});
  resetState();
}

// The user's answer to a planned sort. Returns an error string or null.
export function answer(start) {
  if (job.state !== 'ready' || !decide) return 'There is no sort waiting to start.';
  decide(start === true);
  return null;
}

// Current location of a photo, for thumbnails.
export function photoPath(id) {
  const f = job.files[id];
  if (!f || f.kind !== 'photo' || !f.canThumb) return null;
  return f.moved && !f.restored ? f.target : f.path;
}

// A folder inside the last destination that the user may open, or null.
// `key` is a card key (a path relative to the destination); '' is the destination itself.
export function folderToOpen(key) {
  const dest = lastDest();
  if (!dest || isBusy() || typeof key !== 'string') return null;
  const p = path.resolve(dest, key);
  if (!isInside(p, dest)) return null;
  try { return fs.statSync(p).isDirectory() ? p : null; } catch { return null; }
}

// The last sort's folder: this session's, else the one saved in last-run.json.
export function lastDest() {
  if (job.dest) return job.dest;
  try { return JSON.parse(fs.readFileSync(LAST_RUN, 'utf8')).dest || null; } catch { return null; }
}

// Starts a job in the background. Returns an error string or null.
export function start({ source, dest, speed, mode, layout }) {
  if (job.state === 'ready') return 'A sort is waiting to start. Start or cancel it first.';
  if (isBusy()) return 'Sorting is already running. Wait for it to finish.';
  source = source && path.resolve(source);
  dest = dest && path.resolve(dest);
  const destExisted = !!dest && fs.existsSync(dest);
  const err = validate(source, dest);
  if (err) return err;
  stopAsked = false;
  run(source, dest, speed === 'fast' ? 'fast' : 'watch', mode === 'copy' ? 'copy' : 'move', parseLayout(layout) ? layout : 'type', destExisted).catch(e => {
    if (e === STOP) {
      // Quit before anything was moved: remove the sorted-files folder if this run made it and it is empty.
      if (!destExisted) { try { fs.rmdirSync(dest); } catch { /* not empty, or not made */ } }
      stopped();
      return;
    }
    job.state = 'error';
    emit('error', { message: `Sorting stopped: ${why(e)}. Files already sorted can be put back with Undo.` });
    resetState(); // a page opened now starts clean, not with half a run
  });
  return null;
}

// The whole sort: find, check duplicates and look-alikes, plan, (wait for Start), move or copy, tidy up.
async function run(source, dest, speed, mode, layout, destExisted) {
  resetState();
  // job.dest (the "last sort", for Undo and opening folders) only changes once moving starts.
  Object.assign(job, { state: 'running', source, mode, files: [], counts: newCounts() });
  emit('mode', { mode });
  const c = job.counts;
  const sendCounts = throttle('counts', 250);
  const tick = () => sendCounts(() => ({ ...c }));
  const problems = []; // listed at the top of the list of changes
  const error = e => { c.errors++; problems.push(e.message); emit('error', e); tick(); };

  // Scan
  phase('scan');
  const byType = { photo: 0, video: 0, document: 0 };
  const sendFound = throttle('files-found', 100);
  const { folders, files } = await scan(source, dest, {
    onFile: f => {
      halt();
      c.found++;
      byType[f.kind]++;
      sendFound(() => ({ total: c.found, byType: { ...byType } }));
      tick();
    },
    onSkip: () => { c.skipped++; tick(); },
    onError: message => error({ message }),
  });
  sendFound.flush();
  job.files = files;

  // Exact duplicates
  phase('hash');
  const sendProgress = throttle('progress', 100);
  c.duplicates = await findExactDuplicates(files, {
    onProgress: p => { halt(); sendProgress(p); },
    onError: error,
  });
  sendProgress.flush();
  tick();

  // Look-alike photos
  phase('similar');
  await findSimilar(files, 6, {
    onProgress: p => { halt(); sendProgress(p); },
    onGroup: e => { c.similar += e.memberIds.length; },
    onError: error,
  });
  sendProgress.flush();
  tick();

  // Plan
  const needs = layoutNeeds(layout);
  if (needs.dates) await findYears(files);
  if (needs.places) await findPlaces(files);
  halt();
  const ordered = plan(files, dest, { layout });
  // photos: every photo in the order it will be moved (-1 where no thumbnail can be made), so the
  // sphere can show each photo's thumbnail where it will leave from.
  emit('plan', { cards: cardList(files, layout), dest, photos: ordered.filter(f => f.kind === 'photo').map(f => (f.canThumb ? f.id : -1)) });
  sendCounts.flush();
  emit('counts', { ...c });

  // "Show each file": nothing is touched until the user has seen the plan and pressed Start.
  if (speed === 'watch') {
    job.state = 'ready';
    phase('ready');
    const go = await new Promise(resolve => { decide = resolve; });
    decide = null;
    if (!go) {
      job.state = 'idle';
      // Remove the sorted-files folder only if this run made it and it is still empty.
      if (!destExisted) { try { fs.rmdirSync(dest); } catch { /* not empty, or gone */ } }
      emit('cancelled', {});
      resetState();
      return;
    }
    job.state = 'running';
  }

  // Move
  job.dest = dest;
  try { fs.writeFileSync(LAST_RUN, JSON.stringify({ dest })); } catch { /* best effort */ }
  const orgDir = path.join(dest, '_organizer');
  fs.mkdirSync(orgDir, { recursive: true });
  const s = stamp();
  const logPath = path.join(orgDir, `undo-${s}.jsonl`);
  const reportPath = path.join(orgDir, `report-${s}.html`);
  fs.writeFileSync(logPath, '');

  phase('move');
  await moveAll(ordered, logPath, speed, {
    mode,
    onMove: f => {
      c.moved++;
      emit('move', {
        fileId: f.id, name: f.name, kind: f.kind, folderId: f.folderId, card: f.card,
        isDup: f.dupOf != null, isSimilar: f.similarGroup != null, hasThumb: !!f.canThumb,
      });
      tick();
    },
    onError: error,
    stopped: () => stopAsked,
  });
  const quit = stopAsked;

  // Copying leaves the source folders as they were, so there is nothing to tidy.
  if (mode === 'move' && !quit) {
    phase('clean');
    await cleanEmptyFolders(folders, logPath);
  }

  // Kept so a folder rename can rewrite the list of changes with the new names.
  job.report = { path: reportPath, args: { source, dest, mode, layout, files, counts: c, problems } };
  try { writeReport(reportPath, job.report.args); } catch (e) { error({ message: `Couldn't save the list of changes: ${why(e)}.` }); }

  sendCounts.flush();
  // Quit while moving: the files moved so far stay sorted; the start form offers Undo for them.
  if (quit) { stopped(); return; }
  emit('counts', { ...c });
  job.state = 'done';
  phase('done');
  emit('done', { counts: { ...c }, mode, reportPath, undoLog: logPath });
}

const BAD_NAME = /[<>:"/\\|?*\x00-\x1f]|^\.{1,2}$|[. ]$/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i; // names Windows keeps for devices

// Renames one sorted folder (a card) of the sort just finished. Returns an error string or null.
// The rename goes into the undo log first, so Undo renames it back before moving files back.
export function renameFolder(key, name) {
  if (job.state !== 'done' || !job.report) return 'Folders can be renamed after a sort, until it is undone.';
  name = String(name ?? '').trim();
  if (!name || BAD_NAME.test(name) || RESERVED.test(name) || name.length > 120) {
    return 'A folder name can\'t be empty, end with a dot or space, or contain < > : " / \\ | ? *';
  }
  const dest = job.dest;
  const from = folderToOpen(key);
  const log = findLatestLog(dest);
  if (!from || from === dest || !log) return "That folder isn't there any more.";
  const to = path.join(path.dirname(from), name);
  if (to === from) return null;
  // A different folder of that name is in the way (a change of capitals only is fine on Windows).
  if (fs.existsSync(to) && to.toLowerCase() !== from.toLowerCase()) return `A folder called "${name}" is already there.`;
  try {
    appendLog(log, { op: 'rename', from, to });
    fs.renameSync(from, to);
  } catch (e) {
    return `Couldn't rename the folder: ${why(e)}.`;
  }
  // Files inside now live under the new name: update them, the list of changes, and the cards.
  for (const f of job.files) {
    if (f.target && f.target.startsWith(from + path.sep)) {
      f.target = to + f.target.slice(from.length);
      f.card = path.relative(dest, path.dirname(f.target));
    }
  }
  try { writeReport(job.report.path, job.report.args); } catch { /* the folder rename itself worked */ }
  const filled = {};
  for (const f of job.files) if (f.moved && !f.restored) filled[f.card] = (filled[f.card] || 0) + 1;
  emit('plan', { cards: cardList(job.files, job.report.args.layout) });
  emit('filled', filled);
  return null;
}

// Undoes the most recent run. Returns an error string or null.
export function undo({ speed = 'fast' } = {}) {
  if (job.state === 'ready') return 'A sort is waiting to start. Start or cancel it first.';
  if (isBusy()) return 'Sorting is still running. Wait for it to finish, then undo.';
  const dest = lastDest();
  if (!dest) return 'There is no sort to undo.';
  job.state = 'undoing';
  stopAsked = false;
  (async () => {
    phase('undo');
    const c = job.counts;
    const sendCounts = throttle('counts', 250);
    const { restored, failed, logPath } = await undoLast(dest, {
      speed,
      onMove: e => {
        const f = job.files[e.fileId];
        if (f) f.restored = true;
        c.moved = Math.max(0, c.moved - 1);
        emit('move', f ? { ...e, card: f.card } : e); // f.card has any name given on the card since
        sendCounts(() => ({ ...c }));
      },
      onError: e => { c.errors++; emit('error', e); },
      stopped: () => stopAsked,
    });
    if (stopAsked) { stopped(); return; } // the rest goes back with the next Undo
    sendCounts.flush();
    emit('counts', { ...c });
    job.state = 'idle';
    phase('done');
    emit('undo-done', { restored, failed: failed || 0, undoLog: logPath });
    resetState(); // the run is gone: a page opened now shows the start form, not the old stage
  })().catch(e => {
    job.state = 'error';
    emit('error', { message: `Undo stopped: ${why(e)}. Press the button again to put back the rest.` });
    resetState();
  });
  return null;
}
