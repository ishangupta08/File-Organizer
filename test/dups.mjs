// node test/dups.mjs [--keep]: checks "Find duplicates" on a small purpose-made set of folders
// (test\dup-fixture\A and B). --keep leaves them there to try in the app.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { startDupCheck, dupStatus, moveAside, undoAside, canUndoAside } from '../src/dupcheck.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dup-fixture');
const A = path.join(ROOT, 'A'), B = path.join(ROOT, 'B'), SUB = path.join(A, 'sub');
fs.rmSync(ROOT, { recursive: true, force: true });
for (const d of [A, B, SUB]) fs.mkdirSync(d, { recursive: true });

// One picture's pixels, saved as JPEG with different details (EXIF) each time.
const pic = (seed, w = 320, h = 240) => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#${seed}"/>` +
  `<circle cx="${w / 3}" cy="${h / 2}" r="${h / 3}" fill="#123"/><rect x="${w / 2}" y="20" width="60" height="90" fill="#ec4"/></svg>`)).raw().toBuffer({ resolveWithObject: true });
const jpeg = async (raw, exif) => sharp(raw.data, { raw: raw.info }).withExif(exif).jpeg({ quality: 90 }).toBuffer();
const taken = (d, camera = 'Canon EOS 80D') => ({ IFD0: { Make: camera.split(' ')[0], Model: camera.split(' ').slice(1).join(' ') }, IFD2: { DateTimeOriginal: d } });

const p1 = await pic('c33'), p2 = await pic('3a6'), p3 = await pic('46c'), p4 = await pic('999', 300, 300);
const exact = await jpeg(p1, taken('2016:04:01 10:00:00'));
fs.writeFileSync(path.join(A, 'beach.jpg'), exact);
fs.writeFileSync(path.join(B, 'beach copy.jpg'), exact);                                    // identical bytes
fs.writeFileSync(path.join(A, 'party.jpg'), await jpeg(p2, taken('2015:12:31 23:00:00')));
fs.writeFileSync(path.join(B, 'party.jpg'), await jpeg(p2, taken('2019:06:01 09:30:00')));   // same pixels, other date → ask
fs.writeFileSync(path.join(SUB, 'dog.jpg'), await jpeg(p3, taken('2017:01:01 08:00:00')));
fs.writeFileSync(path.join(B, 'dog.jpg'), await jpeg(p3, { ...taken('2017:01:01 08:00:00'), IFD0: { Make: 'Canon', Model: 'EOS 80D', Copyright: 'Family' } })); // same pixels, same details → same
fs.writeFileSync(path.join(A, 'square.jpg'), await jpeg(p4, taken('2018:01:01 00:00:00')));  // no copy
fs.writeFileSync(path.join(B, 'other.jpg'), await jpeg(await pic('c33', 300, 300), taken('2018:01:01 00:00:00'))); // same size, different picture
fs.writeFileSync(path.join(A, 'clip.mp4'), 'dummy video bytes\n'.repeat(50));
fs.writeFileSync(path.join(B, 'clip.mp4'), 'dummy video bytes\n'.repeat(50));                // identical video

// SUB is inside A: it must not be checked twice.
assert.equal(startDupCheck([A, B, SUB]), null);
while (dupStatus().running) await new Promise(r => setTimeout(r, 50));
const { result, error } = dupStatus();
assert.equal(error, null);
const name = i => path.relative(ROOT, result.files[i].path);
const groups = result.groups.map(g => ({ kind: g.kind, differs: g.differs, files: g.files.map(name).sort() }));
console.log(JSON.stringify(groups, null, 1));

assert.equal(result.checked, 10, 'each file counted once although A\\sub was chosen too');
const find = n => groups.find(g => g.files.some(f => f.endsWith(n)));
assert.deepEqual(find('beach.jpg'), { kind: 'exact', differs: [], files: ['A\\beach.jpg', 'B\\beach copy.jpg'] });
assert.deepEqual(find('clip.mp4').kind, 'exact');
assert.deepEqual(find('party.jpg'), { kind: 'ask', differs: ['date taken'], files: ['A\\party.jpg', 'B\\party.jpg'] });
assert.deepEqual(find('dog.jpg'), { kind: 'same', differs: [], files: ['A\\sub\\dog.jpg', 'B\\dog.jpg'] });
assert.equal(find('square.jpg'), undefined, 'a picture with no copy is not listed');
assert.equal(find('other.jpg'), undefined, 'same size but a different picture is not listed');
assert.equal(groups[0].kind, 'ask', '"Your call" groups come first');
assert.ok(fs.existsSync(path.join(B, 'party.jpg')), 'read-only: nothing moved');

// Moving extra copies aside, then putting them back.
const ASIDE = path.join(ROOT, 'aside');
fs.mkdirSync(ASIDE);
fs.writeFileSync(path.join(ASIDE, 'party.jpg'), 'already here'); // a name clash: must become "party (1).jpg"
const idx = rel => result.files.findIndex(f => path.relative(ROOT, f.path) === rel);
const extras = ['B\\beach copy.jpg', 'A\\party.jpg', 'B\\dog.jpg', 'B\\clip.mp4'].map(idx);
const before = Object.fromEntries(extras.map(i => [i, fs.readFileSync(result.files[i].path)]));
const moved = await moveAside(ASIDE, extras);
assert.equal(moved.error, undefined);
assert.equal(moved.moved.length, 4);
for (const i of extras) assert.ok(!fs.existsSync(result.files[i].path), 'moved away from its folder');
assert.deepEqual(fs.readFileSync(path.join(ASIDE, 'party (1).jpg')), before[idx('A\\party.jpg')], 'clash renamed, bytes intact');
assert.equal(fs.readFileSync(path.join(ASIDE, 'party.jpg'), 'utf8'), 'already here', 'the file already there is untouched');
assert.ok(canUndoAside());
assert.ok((await moveAside(ASIDE, [extras[0]])).error, 'a copy already moved is not moved twice');
const back = await undoAside();
assert.equal(back.restored, 4);
for (const i of extras) assert.deepEqual(fs.readFileSync(result.files[i].path), before[i], 'back in its folder, same bytes');
assert.ok(!fs.existsSync(path.join(ASIDE, 'party (1).jpg')));
assert.equal(fs.readFileSync(path.join(ASIDE, 'party.jpg'), 'utf8'), 'already here');
assert.ok(!canUndoAside(), 'nothing left to put back');
if (!process.argv.includes('--keep')) fs.rmSync(ROOT, { recursive: true, force: true }); // --keep: to try it in the app
console.log('Duplicate check passed.');
