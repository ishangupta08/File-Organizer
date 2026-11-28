// Decides where every file goes (its folder and final name), and describes those folders as
// the cards the page shows.
import fs from 'node:fs';
import path from 'node:path';

// A layout is a first level and an optional sub-folder level, written "first" or "first-second":
//   first: type | year | place     sub-folder: year | month (after year only) | type | place
// So "type-year" is Images\Photos\2018, "place-year" Thailand\2018, "year-type" 2018\Images\Photos.
export const FIRST = ['type', 'year', 'place'];
export const SECOND = ['year', 'month', 'type', 'place'];

// "year-month" -> { first: "year", second: "month" }; null if the layout is not allowed.
export function parseLayout(s) {
  const [first, second = '', extra] = String(s || '').split('-');
  if (extra !== undefined || !FIRST.includes(first)) return null;
  if (second && (!SECOND.includes(second) || second === first || (second === 'month' && first !== 'year'))) return null;
  return { first, second };
}

// Does the layout need dates (year/month) or places looked up?
export function layoutNeeds(layout) {
  const { first, second } = parseLayout(layout);
  const levels = [first, second];
  return { dates: levels.includes('year') || levels.includes('month'), places: levels.includes('place') };
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// A country name as a Windows folder name ("Côte d'Ivoire" is fine; ':' or '?' would not be).
const safeName = s => s.replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/, '');

// "05 May": the number keeps the months in order in Explorer.
export const monthFolder = m => `${String(m).padStart(2, '0')} ${MONTHS[m - 1]}`;

// Folder parts for one level, or null when the file has no value for it (no location, no month).
function levelOf(f, level) {
  if (level === 'type') return f.bin.split('/');
  if (level === 'year') return [String(f.year)];
  if (level === 'month') return f.month ? [monthFolder(f.month)] : null;
  if (level === 'place') return f.place ? [safeName(f.place)] : null;
  return [];
}

// Folder (below dest) for a kept file. A missing sub-folder value is left out (2018\ when the
// month is unknown); a file with no place at the first level is filed by type there instead.
function keptDir(f, layout) {
  const { first, second } = parseLayout(layout);
  const top = levelOf(f, first) || (second === 'type' ? [] : levelOf(f, 'type'));
  return [...top, ...((second && levelOf(f, second)) || [])];
}

// Sets file.target (full destination path) for every file and returns them in move order:
// keepers first, then exact duplicates, then look-alike extras.
// Type first: duplicates go in a "Duplicates" folder inside the type folder of the original they
// copy, look-alikes in one flat "Look-alikes" folder inside the photos folder.
// Year or place first: one flat "Duplicates" and one "Look-alikes" folder at the top.
// (The report names the kept file for each.)
export function plan(files, dest, { layout = 'type' } = {}) {
  const typeFirst = parseLayout(layout).first === 'type';
  const byId = new Map(files.map(f => [f.id, f]));
  // Names taken in each destination folder (lower-cased): what is on disk, plus what this run hands out.
  const taken = new Map();
  // File names already in a folder plus those handed out in this plan, so no name is used twice.
  const namesIn = dir => {
    let s = taken.get(dir);
    if (!s) {
      try { s = new Set(fs.readdirSync(dir).map(n => n.toLowerCase())); } catch { s = new Set(); }
      taken.set(dir, s);
    }
    return s;
  };
  const order = f => (f.dupOf != null ? 1 : f.similarGroup != null ? 2 : 0);
  const sorted = [...files].sort((a, b) => order(a) - order(b) || a.id - b.id);

  for (const f of sorted) {
    let dir;
    if (f.dupOf != null) dir = path.join(dest, ...(typeFirst ? byId.get(f.dupOf).bin.split('/') : []), 'Duplicates');
    else if (f.similarGroup != null) dir = path.join(dest, ...(typeFirst ? f.bin.split('/') : []), 'Look-alikes');
    else dir = path.join(dest, ...keptDir(f, layout));

    const ext = path.extname(f.name);
    const base = f.name.slice(0, f.name.length - ext.length);
    const names = namesIn(dir);
    let name = f.name;
    for (let n = 1; names.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
    names.add(name.toLowerCase());
    f.target = path.join(dir, name);
    f.card = path.relative(dest, dir);
  }
  return sorted;
}

const SET_ASIDE = new Set(['Duplicates', 'Look-alikes']);
const TYPE_ORDER = ['Images', 'Videos', 'Documents'];

// Where a folder's card sits on the stage, and what it says. The name is always the real folder name.
function describe(key, layout) {
  const parts = key.split(path.sep);
  const name = parts[parts.length - 1];
  if (SET_ASIDE.has(name)) {
    return { name, section: 'Set aside', caption: parts.length > 1 ? parts.slice(0, -1).join(' › ') : '', rank: 9 };
  }
  if (parts.length === 1) {
    const year = /^\d{4}$/.test(name);
    // A year whose sub-folder value was unknown: grouped with that year's other folders.
    const { second } = parseLayout(layout);
    if (year && (second === 'month' || second === 'place')) {
      return { name, section: name, caption: second === 'month' ? 'Month unknown' : 'Place unknown', rank: 1 };
    }
    return { name, section: year ? 'Years' : 'Places', caption: '', rank: 1 };
  }
  const t = TYPE_ORDER.indexOf(parts[0]);
  return { name, section: parts.slice(0, -1).join(' › '), caption: '', rank: t >= 0 ? 5 + t : 1 };
}

// One card per destination folder, in stage order, with how many files will land in it.
// kind: photo | video | document when all its files are one kind, else mixed; dup / similar for set-aside.
export function cardList(files, layout = 'type') {
  const cards = new Map();
  for (const f of files) {
    if (!f.card) continue;
    let c = cards.get(f.card);
    if (!c) cards.set(f.card, (c = { key: f.card, ...describe(f.card, layout), total: 0, kind: null }));
    c.total++;
    const kind = f.dupOf != null ? 'dup' : f.similarGroup != null ? 'similar' : f.kind;
    c.kind = c.kind == null || c.kind === kind ? kind : 'mixed';
  }
  const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return [...cards.values()]
    .sort((a, b) => a.rank - b.rank || (a.rank === 1 || a.rank === 9 ? cmp(a.section, b.section) : 0) ||
      cmp(a.key, b.key))
    .map(({ rank, ...c }) => c);
}
