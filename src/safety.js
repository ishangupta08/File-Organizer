// Checks the two chosen folders before anything happens: no whole drives, no Windows folders,
// and the folder to sort may not be inside the folder for sorted files.
import fs from 'node:fs';
import path from 'node:path';
import { why } from './why.js';

const BLOCKED = [
  'C:\\Windows',
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'C:\\ProgramData',
  'C:\\$Recycle.Bin',
  'C:\\System Volume Information',
].map(p => p.toLowerCase());

// A path made comparable: full, no trailing slash, lower case (Windows ignores case).
function norm(p) {
  return path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
}

// Is this the top of a drive, like E:\ ?
export function isDriveRoot(p) {
  const r = path.resolve(p);
  return path.parse(r).root.toLowerCase() === r.toLowerCase();
}

// Drives and Windows folders are never sorted or checked.
export function isBlocked(p) {
  if (isDriveRoot(p)) return true;
  const n = norm(p);
  return BLOCKED.some(b => n === b || n.startsWith(b + '\\'));
}

// Is child inside parent (or the same folder)?
export function isInside(child, parent) {
  // Windows paths are case-insensitive, so compare lower-cased.
  const rel = path.relative(norm(parent), norm(child));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Do two paths name the same folder?
export function samePath(a, b) {
  return norm(a) === norm(b);
}

// Returns an error string, or null when the pair is safe. Creates dest if missing.
export function validate(source, dest) {
  if (!source || !dest) return 'Choose the folder to sort and where to put the sorted files.';
  if (!path.isAbsolute(source) || !path.isAbsolute(dest)) return 'Choose both folders with the Choose… buttons.';
  let st;
  try { st = fs.statSync(source); } catch { return `The folder to sort isn't there any more: ${source}. Choose it again.`; }
  if (!st.isDirectory()) return `${source} is a file, not a folder. Choose a folder to sort.`;
  // Say which kind of protected place it is: a whole drive, or one Windows uses.
  const blocked = (p, which) => (isDriveRoot(p)
    ? `A whole drive can't be ${which}. Choose a folder on ${p} instead, such as ${path.join(p, which === 'sorted' ? 'Photos' : 'Sorted')}.`
    : `Windows uses ${p}, so it can't be ${which}. Choose a folder with your own files.`);
  if (isBlocked(source)) return blocked(source, 'sorted');
  if (isBlocked(dest)) return blocked(dest, 'used for sorted files');
  if (samePath(source, dest)) return 'The folder to sort and the folder for sorted files are the same. Choose a different place for sorted files.';
  if (isInside(source, dest)) return 'The folder to sort is inside the folder for sorted files. Choose another place for sorted files.';
  try {
    if (fs.existsSync(dest) && !fs.statSync(dest).isDirectory()) return `${dest} is a file, not a folder. Choose a folder for sorted files.`;
    fs.mkdirSync(dest, { recursive: true });
  } catch (e) {
    return `Couldn't make the folder for sorted files: ${why(e)}.`;
  }
  return null;
}
