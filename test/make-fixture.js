// Builds test\fixture-src\: nested folders with photos, exact copies, look-alikes, documents,
// a name clash, ignored files and a hidden folder. Writes test\fixture-manifest.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, 'fixture-src');
const MANIFEST = path.join(HERE, 'fixture-manifest.json');

// Seeded random so the fixture is the same every time.
let seed = 20190101;
// Seeded random numbers, so the test folder is the same on every run.
const rand = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ri = (a, b) => Math.floor(a + rand() * (b - a + 1));
const color = () => `rgb(${ri(0, 255)},${ri(0, 255)},${ri(0, 255)})`;

// A small random picture (as SVG) for a test photo.
function svgArt(w, h) {
  const shapes = [];
  for (let i = 0; i < 7; i++) {
    const x = ri(0, w), y = ri(0, h);
    shapes.push(rand() < 0.5
      ? `<circle cx="${x}" cy="${y}" r="${ri(w / 12, w / 4)}" fill="${color()}"/>`
      : `<rect x="${x - w / 6}" y="${y - h / 6}" width="${ri(w / 8, w / 2)}" height="${ri(h / 8, h / 2)}" fill="${color()}" transform="rotate(${ri(0, 90)} ${x} ${y})"/>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="${rand().toFixed(2)}" y2="1">
<stop offset="0" stop-color="${color()}"/><stop offset="1" stop-color="${color()}"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>${shapes.join('')}</svg>`);
}

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const entries = [];
const OLD = new Date('2015-06-01T10:00:00Z');
const NEW = new Date('2021-03-01T10:00:00Z');

// Writes one test file and records in the manifest what should happen to it.
function put(rel, buf, role, extra = {}) {
  const full = path.join(SRC, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buf);
  // Originals are older than their copies, so the original is always the keeper.
  const t = role === 'dup' ? NEW : OLD;
  fs.utimesSync(full, t, t);
  entries.push({ path: rel, sha256: sha(buf), role, ...extra });
  return buf;
}

fs.rmSync(SRC, { recursive: true, force: true });

const folders = [
  'A', 'A\\B', 'A\\B\\C', 'A\\B\\C\\D', 'A\\B2', 'Holiday 2017', 'Holiday 2017\\Beach',
  'Phone backup', 'Phone backup\\DCIM', 'Phone backup\\DCIM\\Camera', 'Misc',
];
const pick = () => folders[ri(0, folders.length - 1)];

// 60 distinct photos (48 JPEG, 12 PNG). Every third JPEG carries a "date taken" (EXIF), which
// decides its year folder; the rest fall back to the modified date (2015).
const photos = [];
for (let i = 1; i <= 60; i++) {
  const w = ri(32, 64) * 10, h = ri(24, 48) * 10;
  const img = sharp(svgArt(w, h));
  const png = i % 5 === 0;
  const taken = !png && i % 3 === 0 ? 2010 + (i % 8) : null;
  const buf = png ? await img.png().toBuffer()
    : await (taken ? img.withExif({ IFD2: { DateTimeOriginal: `${taken}:07:08 09:10:11` } }) : img).jpeg({ quality: 90 }).toBuffer();
  const rel = path.join(pick(), `photo_${String(i).padStart(3, '0')}.${png ? 'png' : 'jpg'}`);
  photos.push({ rel, buf, png });
  put(rel, buf, 'photo', taken ? { year: taken, month: 7 } : { year: OLD.getFullYear() });
}

// Name clash: two different photos called IMG_0001.jpg.
for (const dir of ['A\\B\\C\\D', 'Phone backup\\DCIM\\Camera']) {
  put(path.join(dir, 'IMG_0001.jpg'), await sharp(svgArt(480, 360)).jpeg({ quality: 88 }).toBuffer(), 'photo', { clash: true, year: 2015 });
}

// 10 exact copies of photos, placed in other folders.
for (let i = 0; i < 10; i++) {
  const p = photos[i * 5 + 1];
  let dir;
  do dir = pick(); while (dir === path.dirname(p.rel));
  put(path.join(dir, `copy of ${path.basename(p.rel)}`), p.buf, 'dup', { of: p.rel });
}

// 8 look-alikes: 50% size, JPEG quality 60.
for (let i = 0; i < 8; i++) {
  const p = photos[i * 7 + 3];
  const meta = await sharp(p.buf).metadata();
  const buf = await sharp(p.buf).resize(Math.round(meta.width / 2)).jpeg({ quality: 60 }).toBuffer();
  put(path.join(pick(), `small_${path.basename(p.rel, path.extname(p.rel))}.jpg`), buf, 'similar', { of: p.rel });
}

// Dummy documents and videos (content need not be valid), some exact copies.
const docs = [
  ['Misc\\invoice.pdf', 'pdf'], ['A\\B\\manual.pdf', 'pdf'], ['A\\letter.docx', 'docx'],
  ['Holiday 2017\\budget.xlsx', 'xlsx'], ['A\\B2\\notes.txt', 'txt'], ['Misc\\slides.pptx', 'pptx'],
  ['Phone backup\\clip1.mp4', 'mp4'], ['A\\B\\C\\clip2.mp4', 'mp4'],
];
const docBufs = docs.map(([rel], i) => put(rel, Buffer.from(`dummy ${rel} #${i}\n`.repeat(20 + i)), 'doc', { year: 2015 }));
put('A\\B\\C\\D\\invoice (old).pdf', docBufs[0], 'dup', { of: docs[0][0] });
put('Holiday 2017\\Beach\\letter.docx', docBufs[2], 'dup', { of: docs[2][0] });
put('Misc\\clip1 copy.mp4', docBufs[6], 'dup', { of: docs[6][0] });

// Sub-folder cases: stickers, screenshots, GIFs, a WhatsApp animated GIF (an mp4).
// Their years come from the date in the name.
put('WhatsApp\\Media\\WhatsApp Stickers\\STK-20200322-WA0032.webp', await sharp(svgArt(256, 256)).webp().toBuffer(), 'photo', { year: 2020, month: 3 });
put('WhatsApp\\Media\\WhatsApp Stickers\\STK-20210118-WA0016.webp', await sharp(svgArt(256, 256)).webp().toBuffer(), 'photo', { year: 2021, month: 1 });
put('Phone backup\\Screenshots\\Screenshot_20180411-101500.png', await sharp(svgArt(360, 640)).png().toBuffer(), 'photo', { year: 2018, month: 4 });
put('Phone backup\\Screenshots\\Screenshot_20180412-090000.png', await sharp(svgArt(360, 640)).png().toBuffer(), 'photo', { year: 2018, month: 4 });
put('Misc\\funny.gif', await sharp(svgArt(200, 150)).gif().toBuffer(), 'photo', { year: 2015 });
put('WhatsApp\\Media\\WhatsApp Animated Gifs\\VID-20190101-WA0001.mp4', Buffer.from('dummy animated gif video\n'.repeat(9)), 'doc', { year: 2019, month: 1 });
// A Facebook download: the 13-digit number in its name is the date (2018-06-30).
put('Misc\\FB_IMG_1530366830030.jpg', await sharp(svgArt(400, 300)).jpeg({ quality: 85 }).toBuffer(), 'photo', { year: 2018, month: 6 });

// Photos and a video that saved where they were taken (for "By place").
const dms = d => `${Math.floor(d)}/1 ${Math.floor((d % 1) * 60)}/1 ${Math.round((((d % 1) * 60) % 1) * 6000)}/100`;
const gpsPhoto = (lat, lon) => sharp(svgArt(480, 360)).withExif({
  IFD3: { GPSLatitudeRef: lat < 0 ? 'S' : 'N', GPSLatitude: dms(Math.abs(lat)), GPSLongitudeRef: lon < 0 ? 'W' : 'E', GPSLongitude: dms(Math.abs(lon)) },
}).jpeg({ quality: 88 }).toBuffer();
put('Travel\\bangkok_1.jpg', await gpsPhoto(13.75, 100.5), 'photo', { year: 2015, place: 'Thailand' });
put('Travel\\phuket_2.jpg', await gpsPhoto(7.88, 98.39), 'photo', { year: 2015, place: 'Thailand' });
put('Travel\\tokyo.jpg', await gpsPhoto(35.68, 139.69), 'photo', { year: 2015, place: 'Japan' });
put('Travel\\hong_kong.jpg', await gpsPhoto(22.32, 114.17), 'photo', { year: 2015, place: 'Hong Kong' });
put('Travel\\tokyo_clip.mp4', Buffer.from('dummy video ©xyz+35.6895+139.6917/ end\n'.repeat(3), 'latin1'), 'doc', { year: 2015, place: 'Japan' });

// Flat, low-detail photos (whiteboards, plain pages): different pictures that must NOT be grouped.
for (let i = 0; i < 3; i++) {
  const lines = Array.from({ length: 6 }, () =>
    `<line x1="${ri(20, 200)}" y1="${ri(20, 460)}" x2="${ri(300, 620)}" y2="${ri(20, 460)}" stroke="#bbb" stroke-width="2"/>`).join('');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="100%" height="100%" fill="#f4f4f2"/>${lines}</svg>`);
  put(`Holiday 2017\\notes_${i + 1}.jpg`, await sharp(svg).jpeg({ quality: 85 }).toBuffer(), 'photo', { flat: true, year: 2015 });
}

// Ignored files stay where they are.
put('Misc\\song.mp3', Buffer.from('not really an mp3'), 'ignored');
put('Phone backup\\app.apk', Buffer.from('not really an apk'), 'ignored');

// Hidden folder: must be skipped entirely.
put('Phone backup\\.thumbnails\\thumb_001.jpg', await sharp(svgArt(96, 72)).jpeg().toBuffer(), 'hidden');

fs.writeFileSync(MANIFEST, JSON.stringify({ root: 'fixture-src', files: entries }, null, 2));
const n = r => entries.filter(e => e.role === r).length;
console.log(`Fixture: ${entries.length} files in ${SRC}`);
console.log(`  photos ${n('photo')}, docs/videos ${n('doc')}, exact copies ${n('dup')}, look-alikes ${n('similar')}, ignored ${n('ignored')}, hidden ${n('hidden')}`);
