// The local web server: serves the page, the API the page calls, thumbnails and the live event
// stream. Listens on 127.0.0.1 only; every POST must carry the token printed into the page.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { exec, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { sseHandler, onEvent } from './src/events.js';
import * as job from './src/job.js';
import { startDupCheck, startDupLoad, dupStatus, dupFile, isChecking, moveAside, recycle, undoAside, canUndoAside, stopDupCheck } from './src/dupcheck.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// libvips' cache keeps files open on Windows, which makes later moves fail with EBUSY.
sharp.cache(false);
const PORT = 4317;
const HOST = '127.0.0.1';
const URL = `http://${HOST}:${PORT}`;
const TOKEN = crypto.randomBytes(16).toString('hex');
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const app = express();
app.disable('x-powered-by');

// Only this PC, only through the expected host name (blocks DNS-rebinding), token on every POST.
app.use((req, res, next) => {
  if (!ALLOWED_HOSTS.has(String(req.headers.host).toLowerCase())) return res.status(403).send('Forbidden');
  if (req.method === 'POST' && req.get('X-Token') !== TOKEN) return res.status(403).json({ ok: false, error: 'Bad token' });
  next();
});
// A saved duplicates list can name thousands of files; everything else is small.
const smallJson = express.json({ limit: '64kb' }), listJson = express.json({ limit: '16mb' });
app.use((req, res, next) => (req.path === '/api/dups/load' ? listJson : smallJson)(req, res, next));

const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// The page, with this run's token and the app's version (shown in the footer). The logo's address carries the file's date (icon.svg?v=...), so
// when the logo changes, the window, tab and taskbar fetch the new one instead of a cached copy.
app.get(['/', '/index.html'], (req, res) => {
  const iconDate = Math.round(fs.statSync(path.join(ROOT, 'public', 'icon.svg')).mtimeMs);
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8')
    .replace('__TOKEN__', TOKEN).replace('__VERSION__', VERSION).replace(/icon\.(svg|png)/g, `icon.$1?v=${iconDate}`);
  res.type('html').set('Cache-Control', 'no-store').send(html);
});
// The logo as a 256 px PNG, made from icon.svg: Edge's app window and the taskbar use a PNG icon.
let iconPng = null;
app.get('/icon.png', async (req, res) => {
  iconPng ??= await sharp(path.join(ROOT, 'public', 'icon.svg'), { density: 300 }).resize(256, 256).png().toBuffer();
  res.type('png').set('Cache-Control', 'no-cache').send(iconPng);
});
app.use(express.static(path.join(ROOT, 'public'), { index: false }));

app.get('/api/drives', (req, res) => {
  const drives = [];
  for (let c = 65; c <= 90; c++) {
    const d = `${String.fromCharCode(c)}:\\`;
    if (fs.existsSync(d)) drives.push(d);
  }
  res.json(drives);
});

app.get('/api/list', async (req, res) => {
  const p = req.query.path ? path.resolve(String(req.query.path)) : null;
  if (!p) return res.status(400).json({ error: 'path required' });
  let entries;
  try {
    entries = await fs.promises.readdir(p, { withFileTypes: true });
  } catch (e) {
    return res.status(400).json({ error: `Cannot open ${p}: ${e.code || e.message}` });
  }
  const folders = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name.startsWith('$')) continue;
    const full = path.join(p, e.name);
    try { await fs.promises.access(full, fs.constants.R_OK); } catch { continue; }
    folders.push({ name: e.name, path: full });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const parent = path.dirname(p);
  res.json({ path: p, parent: parent === p ? null : parent, folders });
});

app.post('/api/start', (req, res) => {
  const { source, dest, speed, mode, layout } = req.body || {};
  const error = isChecking() ? 'A duplicate check is running. Wait for it to finish.' : job.start({ source, dest, speed, mode, layout });
  res.json(error ? { ok: false, error } : { ok: true });
});

// The answer to a planned sort in "Show each file": { start: true } or { start: false } (cancel).
app.post('/api/go', (req, res) => {
  const error = job.answer((req.body || {}).start);
  res.json(error ? { ok: false, error } : { ok: true });
});

// Quits what is running (the user clicked the logo and said yes): a sort, an Undo, or a duplicate check.
app.post('/api/stop', (req, res) => {
  const error = dupStatus().running ? stopDupCheck() : job.stop();
  res.json(error ? { ok: false, error } : { ok: true });
});

app.post('/api/undo', (req, res) => {
  const error = job.undo(req.body || {});
  res.json(error ? { ok: false, error } : { ok: true });
});

// Opens a sorted folder in File Explorer. Only folders inside the last destination.
app.post('/api/open', (req, res) => {
  const p = job.folderToOpen((req.body || {}).key);
  if (!p) return res.json({ ok: false, error: "That folder isn't there any more. It may have been moved, or the sort was undone." });
  // No shell: the path goes to Explorer as a single argument.
  spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' }).unref();
  res.json({ ok: true });
});

// ---------- Find duplicates (read-only) ----------
app.post('/api/dups', (req, res) => {
  const error = job.isBusy() ? 'A sort is running. Wait for it to finish.' : startDupCheck((req.body || {}).folders);
  res.json(error ? { ok: false, error } : { ok: true });
});
// A list saved earlier ({ paths }): the same check, on just those files, if they are still there.
app.post('/api/dups/load', (req, res) => {
  const error = job.isBusy() ? 'A sort is running. Wait for it to finish.' : startDupLoad((req.body || {}).paths);
  res.json(error ? { ok: false, error } : { ok: true });
});
// Progress while it runs ({ running, step, done, total }), then { result } or { error }.
app.get('/api/dups', (req, res) => res.json({ ...dupStatus(), canUndoAside: canUndoAside() }));

// Moves the chosen extra copies into one folder: { aside, files: [file numbers] }. Undo below.
app.post('/api/dups/move', async (req, res) => {
  if (job.isBusy()) return res.json({ ok: false, error: 'A sort is running. Wait for it to finish.' });
  const { aside, files } = req.body || {};
  const r = await moveAside(aside, files);
  res.json(r.error ? { ok: false, error: r.error } : { ok: true, ...r });
});
// Sends the chosen extra copies to the Recycle Bin: { files: [i, …] } → { deleted: [i], errors }.
app.post('/api/dups/delete', async (req, res) => {
  if (job.isBusy()) return res.json({ ok: false, error: 'A sort is running. Wait for it to finish.' });
  const r = await recycle((req.body || {}).files);
  res.json(r.error ? { ok: false, error: r.error } : { ok: true, ...r });
});
app.post('/api/dups/undo', async (req, res) => {
  const r = await undoAside();
  res.json(r.error ? { ok: false, error: r.error } : { ok: true, ...r });
});

// A picture of the last result: ?size=480 for the preview on its card, ?size=1800 for the viewer.
// The whole picture is shown (no cropping), upright; never enlarged beyond the original.
app.get('/api/dupimage/:i', async (req, res) => {
  const f = dupFile(Number(req.params.i));
  const size = Math.min(2400, Math.max(64, Number(req.query.size) || 480));
  if (!f || !f.thumb) return res.sendStatus(404);
  try {
    const buf = await sharp(await fs.promises.readFile(f.movedTo || f.path), { failOn: 'none' }).rotate()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    res.type('jpeg').set('Cache-Control', 'private, max-age=600').send(buf);
  } catch { res.sendStatus(404); }
});

// Opens Explorer with that file selected, to look at it before deciding.
app.post('/api/reveal', (req, res) => {
  const f = dupFile(Number((req.body || {}).i));
  const where = f && (f.movedTo || f.path); // where the copy is now
  if (!where || !fs.existsSync(where)) return res.json({ ok: false, error: "That file isn't there any more." });
  spawn('explorer.exe', [`/select,${where}`], { detached: true, stdio: 'ignore' }).unref();
  res.json({ ok: true });
});

// Renames a sorted folder from its card: { key, name }.
app.post('/api/rename', (req, res) => {
  const { key, name } = req.body || {};
  const error = job.renameFolder(key, name);
  res.json(error ? { ok: false, error } : { ok: true });
});

app.get('/api/status', (req, res) => res.json(job.status()));

// The newest report of the last run (the browser cannot open local file paths itself).
app.get('/api/report', (req, res) => {
  const p = job.latestReport();
  if (!p) return res.status(404).send('No report yet.');
  res.set('Cache-Control', 'no-store').sendFile(p);
});

// File ids restart with every run, so the cache does too.
const thumbs = new Map();
onEvent(name => { if (name === 'mode') thumbs.clear(); });
app.get('/api/thumb/:id', async (req, res) => {
  const id = Number(req.params.id);
  try {
    let buf = thumbs.get(id);
    if (!buf) {
      const p = job.photoPath(id);
      if (!p) return res.sendStatus(404);
      // Read into memory first: sharp holding the file open would block moving it (EBUSY).
      buf = await sharp(await fs.promises.readFile(p), { failOn: 'none' }).rotate().resize(64, 64, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
      thumbs.set(id, buf);
    }
    res.type('jpeg').set('Cache-Control', 'no-store').send(buf);
  } catch {
    res.sendStatus(404);
  }
});

app.get('/api/events', sseHandler);

// Opens the app in the default browser (not when started by the .exe or the tests).
const openBrowser = () => {
  if (process.platform === 'win32' && !process.env.NO_BROWSER && !process.argv.includes('--no-browser')) exec(`start "" "${URL}"`);
};

const server = app.listen(PORT, HOST, () => {
  console.log(`Open ${URL}`);
  openBrowser();
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log('File Organizer is already open (another window is running it). Opening it in your browser...');
    openBrowser();
    setTimeout(() => process.exit(0), 4000); // long enough to read before this window closes
    return;
  }
  throw e;
});
