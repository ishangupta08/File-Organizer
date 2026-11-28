// The year (and month) of every file, for the Year and Month folder levels.
import { pool } from './hasher.js';
import { readMeta, validYear } from './exif.js';

// IMG_20180512_…, VID-20190101-WA0001, Screenshot_2019-05-12-…, WhatsApp Image 2020-05-12 at …
const NAME_DATE = /(?:^|\D)((?:19|20)\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:\D|$)/;

// FB_IMG_1530366830030.jpg: milliseconds since 1970 (13 digits).
const NAME_MS = /(?:^|\D)(1\d{12})(?:\D|$)/;

// A year and month found in a file name (e.g. IMG_20190314 or a phone's timestamp), or null.
function nameDate(name) {
  const m = NAME_DATE.exec(name);
  if (m && validYear(+m[1])) return { year: +m[1], month: +m[2] };
  const ms = NAME_MS.exec(name);
  if (!ms) return null;
  const d = new Date(+ms[1]);
  return validYear(d.getFullYear()) ? { year: d.getFullYear(), month: d.getMonth() + 1 } : null;
}

// Sets file.year, file.month and file.yearFrom ('photo' | 'name' | 'modified') on every file:
// the date a photo was taken, else a date in the file name, else the date it was last changed.
// The modified date gives a year only (month = null): copying between devices often resets it,
// so it is too rough to file by month.
export async function findYears(files) {
  await pool(files, 8, async f => {
    let d = null, from = null;
    if (f.kind === 'photo' && (d = (await readMeta(f)).date)) from = 'photo';
    if (!d && (d = nameDate(f.name))) from = 'name';
    if (!d) { d = { year: new Date(f.mtimeMs).getFullYear(), month: null }; from = 'modified'; }
    f.year = d.year;
    f.month = d.month;
    f.yearFrom = from;
  });
}
