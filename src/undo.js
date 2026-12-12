// Undo: replays the newest undo log backwards. Moved files go back; copies are deleted only if
// they are still exactly what the app made.
import fs from 'node:fs';
import path from 'node:path';
import { moveFile, sleep } from './mover.js';
import { sha256File } from './hasher.js';
import { why } from './why.js';

// The newest undo log in <folder>\_organizer that has not been undone yet, or null.
export function findLatestLog(dest) {
  const dir = path.join(dest, '_organizer');
  let names;
  try { names = fs.readdirSync(dir); } catch { return null; }
  const logs = names
    .filter(n => /^undo-\d{8}-\d{6}\.jsonl$/.test(n) && !names.includes(n + '.undone'))
    .sort();
  return logs.length ? path.join(dir, logs[logs.length - 1]) : null;
}

// Was the newest run a copy? (Undo then removes the copies instead of moving files back.)
export function logMode(logPath) {
  try {
    const first = fs.readFileSync(logPath, 'utf8').split('\n', 1)[0];
    return JSON.parse(first).op === 'copy' ? 'copy' : 'move';
  } catch { return 'move'; }
}

// Removes empty folders under `dir` (bottom-up), skipping `_organizer`. Keeps `dir` itself.
async function removeEmptyDirs(dir, isRoot = true) {
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.isDirectory() && !(isRoot && e.name === '_organizer')) await removeEmptyDirs(path.join(dir, e.name), false);
  }
  if (!isRoot) {
    try {
      if ((await fs.promises.readdir(dir)).length === 0) await fs.promises.rmdir(dir);
    } catch { /* leave it */ }
  }
}

// Reverses the newest not-yet-undone run in `dest`. Moves go back; copies are removed, but only
// when the copy is still exactly what was made (never a file the user changed or put there).
export async function undoLast(dest, { speed = 'fast', onMove = () => {}, onError = () => {}, stopped = () => false } = {}) {
  const logPath = findLatestLog(dest);
  if (!logPath) return { restored: 0, failed: 0, logPath: null };
  const entries = [];
  for (const line of fs.readFileSync(logPath, 'utf8').split('\n')) {
    if (!line) continue;
    try { entries.push(JSON.parse(line)); } catch { /* a half-written last line after a crash */ }
  }
  const copiedSha = new Map(entries.filter(e => e.op === 'copied').map(e => [e.to, e.sha]));

  let restored = 0, failed = 0, halted = false;
  for (const e of entries.reverse()) {
    if (stopped()) { halted = true; break; } // the user quit: the rest is put back by the next Undo
    try {
      if (e.op === 'rmdir') {
        await fs.promises.mkdir(e.path, { recursive: true });
        continue;
      } else if (e.op === 'rename') {
        // A folder renamed from its card: name it back first, so the files' logged paths fit again.
        const sameName = e.from.toLowerCase() === e.to.toLowerCase();
        if (fs.existsSync(e.to) && (sameName || !fs.existsSync(e.from))) await fs.promises.rename(e.to, e.from);
        continue;
      } else if (e.op === 'move') {
        if (!fs.existsSync(e.to) || fs.existsSync(e.from)) continue;
        await moveFile(e.to, e.from);
      } else if (e.op === 'copy') {
        if (!fs.existsSync(e.to)) continue;
        const expected = copiedSha.get(e.to) ?? (fs.existsSync(e.from) ? await sha256File(e.from) : null);
        if (!expected || (await sha256File(e.to)) !== expected) {
          throw new Error('the copy was changed after it was made, so it was kept');
        }
        await fs.promises.unlink(e.to);
      } else continue;
      restored++;
      onMove({
        fileId: e.fileId, name: path.basename(e.from), kind: e.kind, folderId: e.folderId,
        card: e.card ?? path.relative(dest, path.dirname(e.to)), reverse: true,
      });
      if (speed === 'watch') await sleep(40);
    } catch (err) {
      failed++;
      onError({ fileId: e.fileId, message: `Couldn't put back ${e.to || e.path}: ${why(err)}.` });
    }
  }
  await removeEmptyDirs(dest);
  // Only mark the run undone when everything came back, so pressing Undo again retries the rest.
  if (!failed && !halted) fs.writeFileSync(logPath + '.undone', new Date().toISOString());
  return { restored, failed, logPath, stopped: halted };
}
