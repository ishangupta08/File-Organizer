// Reads what a photo or video says about itself: the date it was taken and where (GPS).
// Only the start (and for videos the end) of each file is read, never the whole file.
import fs from 'node:fs';

const HEAD = 256 * 1024; // a photo's EXIF block sits near the start
const TAIL = 512 * 1024; // a video's metadata is often at the end
export const MIN_YEAR = 1990;

export const validYear = y => y >= MIN_YEAR && y <= new Date().getFullYear();

// Reads a block from the start ("head") or end ("tail") of a file; details are usually near one of them.
async function readAt(p, where) {
  const fh = await fs.promises.open(p, 'r');
  try {
    const { size } = await fh.stat();
    const len = Math.min(where === 'tail' ? TAIL : HEAD, size);
    const buf = Buffer.allocUnsafe(len); // only the bytes read are used
    const { bytesRead } = await fh.read(buf, 0, len, where === 'tail' ? size - len : 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

// "2018:05:12 10:00:00" (EXIF) → { year: 2018, month: 5, text: "2018:05:12 10:00:00" }, or null.
function exifDate(s) {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s);
  return m && +m[2] >= 1 && +m[2] <= 12 && validYear(+m[1]) ? { year: +m[1], month: +m[2], text: s.slice(0, 19) } : null;
}

// Reads a TIFF block (JPEG's EXIF, or a raw/TIFF file itself).
// date: DateTimeOriginal, else DateTimeDigitized, else DateTime. gps: { lat, lon } in degrees.
// camera: Make + Model, e.g. "samsung SM-G950F".
function readTiff(buf, start) {
  const out = { date: null, gps: null, camera: null };
  if (start + 8 > buf.length) return out;
  const order = buf.toString('latin1', start, start + 2);
  if (order !== 'II' && order !== 'MM') return out;
  const le = order === 'II';
  const u16 = o => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = o => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const inside = (o, n) => o >= 0 && o + n <= buf.length;

  // Every entry of one IFD: tag → { type, count, at } (at = where its 4-byte value field is).
  const ifd = off => {
    const tags = new Map();
    const at = start + off;
    if (!off || !inside(at, 2)) return tags;
    const n = u16(at);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (!inside(e, 12)) break;
      tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
    }
    return tags;
  };
  // A text value (camera name, date, ...) from a TIFF tag, or null.
  const ascii = t => {
    if (!t || t.type !== 2) return null;
    const o = t.count <= 4 ? t.at : start + u32(t.at);
    return inside(o, t.count) ? buf.toString('latin1', o, o + t.count).replace(/\0.*$/, '') : null;
  };
  // Degrees, minutes, seconds as three RATIONALs.
  const dms = t => {
    if (!t || t.type !== 5 || t.count < 3) return null;
    const o = start + u32(t.at);
    if (!inside(o, 24)) return null;
    const r = i => { const d = u32(o + i * 8 + 4); return d ? u32(o + i * 8) / d : 0; };
    return r(0) + r(1) / 60 + r(2) / 3600;
  };

  // A number tag: SHORT, LONG or (S)RATIONAL.
  const num = t => {
    if (!t) return null;
    if (t.type === 3) return u16(t.at);
    if (t.type === 4) return u32(t.at);
    if (t.type !== 5 && t.type !== 10) return null;
    const o = start + u32(t.at);
    if (!inside(o, 8)) return null;
    const d = u32(o + 4);
    return d ? u32(o) / d : null;
  };

  const ifd0 = ifd(u32(start + 4));
  out.camera = [ascii(ifd0.get(0x010f)), ascii(ifd0.get(0x0110))].filter(Boolean).join(' ').trim() || null;
  const ex = ifd0.has(0x8769) ? ifd(u32(ifd0.get(0x8769).at)) : new Map();
  // The rest of what a photo usually says about itself, for "Find duplicates" to show.
  out.props = {
    digitized: ascii(ex.get(0x9004)), lens: ascii(ex.get(0xa434)),
    exposure: num(ex.get(0x829a)), fnumber: num(ex.get(0x829d)), iso: num(ex.get(0x8827)), focal: num(ex.get(0x920a)),
    software: ascii(ifd0.get(0x0131)), artist: ascii(ifd0.get(0x013b)), copyright: ascii(ifd0.get(0x8298)),
  };
  for (const t of [ex.get(0x9003), ex.get(0x9004), ifd0.get(0x0132)]) {
    const s = ascii(t);
    if (s && (out.date = exifDate(s))) break;
  }
  if (ifd0.has(0x8825)) {
    const g = ifd(u32(ifd0.get(0x8825).at));
    const lat = dms(g.get(2)), lon = dms(g.get(4));
    if (lat != null && lon != null && (lat || lon)) {
      out.gps = {
        lat: ascii(g.get(1)) === 'S' ? -lat : lat,
        lon: ascii(g.get(3)) === 'W' ? -lon : lon,
      };
    }
  }
  return out;
}

const NONE = { date: null, gps: null, camera: null };
// Does a TIFF block start at offset o? (Little-endian "II*" or big-endian "MM*".)
const isTiff = (buf, o) => {
  const h = buf.toString('latin1', o, o + 4);
  return h === 'II*\0' || h === 'MM\0*';
};

// Finds the EXIF details in a JPEG, TIFF/raw, PNG, WebP or HEIC/AVIF file and reads them.
function photoMeta(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    // JPEG: walk the segments to APP1 "Exif".
    let o = 2;
    while (o + 4 <= buf.length && buf[o] === 0xff) {
      const marker = buf[o + 1];
      if (marker === 0xda) break; // image data starts: no EXIF
      const len = buf.readUInt16BE(o + 2);
      if (marker === 0xe1 && buf.toString('latin1', o + 4, o + 10) === 'Exif\0\0') return readTiff(buf, o + 10);
      o += 2 + len;
    }
    return NONE;
  }
  if (isTiff(buf, 0)) return readTiff(buf, 0); // TIFF and most raw formats
  // PNG keeps a bare TIFF block in an eXIf chunk (after the 4-byte type).
  if (buf.toString('latin1', 1, 4) === 'PNG') {
    const i = buf.indexOf('eXIf', 8, 'latin1');
    return i >= 0 && isTiff(buf, i + 4) ? readTiff(buf, i + 4) : NONE;
  }
  // WebP: an EXIF chunk (type + 4-byte size), with or without an "Exif\0\0" prefix.
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const i = buf.indexOf('EXIF', 12, 'latin1');
    if (i >= 0 && isTiff(buf, i + 8)) return readTiff(buf, i + 8);
  }
  // HEIC / HEIF / AVIF (and the WebP prefix form): the EXIF item holds "Exif\0\0" then the TIFF block.
  for (let i = buf.indexOf('Exif\0\0', 0, 'latin1'); i >= 0; i = buf.indexOf('Exif\0\0', i + 1, 'latin1')) {
    if (isTiff(buf, i + 6)) return readTiff(buf, i + 6);
  }
  return NONE;
}

// HEIF files can keep their EXIF item after the image data.
const MAYBE_AT_END = /\.(heic|heif|avif)$/i;

// Phone videos store their place as ISO 6709 text: "+35.6895+139.6917+012.000/"
// (in the ©xyz atom, or Apple's com.apple.quicktime.location.ISO6709 key).
const ISO6709 = /([+-]\d{2}\.\d{3,})([+-]\d{3}\.\d{3,})/;

// The GPS position a phone saves in a video ("+12.34+056.78" style text), or null.
function videoGps(buf) {
  const m = ISO6709.exec(buf.toString('latin1'));
  if (!m) return null;
  const lat = +m[1], lon = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? { lat, lon } : null;
}

// What the file itself says about when and where: { date, gps }, either may be null.
// Kept on the file, so layouts that need both date and place read each header once.
export async function readMeta(file) {
  return (file.meta ??= await readMetaFromDisk(file));
}

// Reads date, place and camera of a photo or video from disk (never throws: unknown is null).
async function readMetaFromDisk(file) {
  try {
    if (file.kind === 'photo') {
      const m = photoMeta(await readAt(file.path, 'head'));
      return m.date || m.gps || !MAYBE_AT_END.test(file.path) ? m : photoMeta(await readAt(file.path, 'tail'));
    }
    if (file.kind === 'video') {
      const gps = videoGps(await readAt(file.path, 'head')) || videoGps(await readAt(file.path, 'tail'));
      return { date: null, gps };
    }
  } catch { /* unreadable: nothing known */ }
  return { date: null, gps: null };
}
