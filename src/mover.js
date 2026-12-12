// Moves or copies the planned files. Each step is written to the undo log *before* it happens,
// so even a crash mid-way can be undone.
import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from './hasher.js';
import { why } from './why.js';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Adds one line to the undo log. Called before each change, so a crash never loses one.
export function appendLog(logPath, entry) {
  fs.appendFileSync(logPath, JSON.stringify(entry) + '\n');
}

// Copies one file and checks the copy byte-for-byte. Returns the content hash.
// If the copy fails part-way (disk full, drive removed), the half-written copy is removed;
// a file that was already at `to` (EEXIST) is someone else's and is never touched.
export async function copyFile(from, to) {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
  } catch (e) {
    if (e.code !== 'EEXIST') await fs.promises.rm(to, { force: true }).catch(() => {});
    throw e;
  }
  const [a, b] = await Promise.all([sha256File(from), sha256File(to)]);
  if (a !== b) {
    await fs.promises.unlink(to);
    throw new Error("the copy didn't match the original, so it was removed and the original kept");
  }
  return b;
}

// Moves one file. Across drives (EXDEV) it copies, checks both hashes, then removes the original.
export async function moveFile(from, to) {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.promises.rename(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await copyFile(from, to);
    await fs.promises.unlink(from);
  }
}

// Moves (or copies) every planned file, logging each one before it happens.
export async function moveAll(files, logPath, speed, { mode = 'move', onMove = () => {}, onError = () => {}, stopped = () => false } = {}) {
  for (const f of files) {
    if (stopped()) break; // the user quit: files moved so far stay logged, so Undo still works
    appendLog(logPath, { op: mode, from: f.path, to: f.target, fileId: f.id, folderId: f.folderId, card: f.card, kind: f.kind });
    try {
      if (mode === 'copy') {
        const sha = await copyFile(f.path, f.target);
        appendLog(logPath, { op: 'copied', to: f.target, sha });
      } else await moveFile(f.path, f.target);
      f.moved = true;
      onMove(f);
    } catch (e) {
      onError({ fileId: f.id, message: `Couldn't ${mode} ${f.path}: ${why(e)}.` });
    }
    if (speed === 'watch') await sleep(40);
  }
}

// Removes source folders left empty, deepest first. Never removes the source root.
export async function cleanEmptyFolders(folders, logPath) {
  const depth = new Map([[0, 0]]);
  for (const f of folders) if (f.parentId != null) depth.set(f.id, depth.get(f.parentId) + 1);
  const ordered = folders.filter(f => f.id !== 0).sort((a, b) => depth.get(b.id) - depth.get(a.id));
  for (const f of ordered) {
    try {
      const entries = await fs.promises.readdir(f.path);
      if (entries.length) continue;
      appendLog(logPath, { op: 'rmdir', path: f.path, folderId: f.id });
      await fs.promises.rmdir(f.path);
    } catch {
      // Unreadable or already gone: leave it alone.
    }
  }
}
