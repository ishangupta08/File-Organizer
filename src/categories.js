// File → { kind, bin, canFingerprint }. Anything not listed is ignored (left in place).
// Images and videos are split further by name and folder (stickers, GIFs, screenshots…).
const KIND_BY_EXT = new Map();
const add = (kind, exts) => exts.forEach(e => KIND_BY_EXT.set(e, kind));
add('photo', ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'heic', 'heif', 'tif', 'tiff', 'cr2', 'nef', 'dng', 'arw', 'raw']);
add('video', ['mp4', 'mov', 'avi', 'mkv', '3gp', 'wmv', 'm4v', 'mts', 'm2ts', 'mpg', 'mpeg', 'webm', 'flv']);

const DOC_BIN = new Map();
const doc = (bin, exts) => exts.forEach(e => DOC_BIN.set(e, bin));
doc('Documents/PDF', ['pdf']);
doc('Documents/Word', ['doc', 'docx', 'odt', 'rtf']);
doc('Documents/Excel', ['xls', 'xlsx', 'ods', 'csv']);
doc('Documents/PowerPoint', ['ppt', 'pptx', 'odp']);
doc('Documents/Text', ['txt']);

const RAW = new Set(['cr2', 'nef', 'dng', 'arw', 'raw']);
// sharp's prebuilt engine cannot decode HEIC/HEIF or camera raw.
const NO_DECODE = new Set(['heic', 'heif', ...RAW]);

// Which Images sub-folder a picture goes to: GIFs, Raw, Stickers, Screenshots or Photos.
function imageBin(name, ext, folder) {
  if (ext === 'gif') return 'Images/GIFs';
  if (RAW.has(ext)) return 'Images/Raw';
  if (/^stk-/i.test(name) || /sticker/i.test(folder)) return 'Images/Stickers';
  if (/screen ?shot/i.test(name) || /screen ?shots?/i.test(folder)) return 'Images/Screenshots';
  return 'Images/Photos';
}

// Which Videos sub-folder a video goes to: GIFs, Screen recordings or Videos.
function videoBin(name, folder) {
  if (/animated gifs?/i.test(folder) || /(^|[-_ ])gif([-_ .]|$)/i.test(name)) return 'Videos/GIFs';
  if (/screen ?rec(ord(ing)?)?/i.test(name) || /screen ?rec(ord(ing)?s?)?/i.test(folder)) return 'Videos/Screen recordings';
  return 'Videos/Videos';
}

// `folder` is the full path of the folder holding the file (optional; used for WhatsApp-style folders).
export function categorize(filename, folder = '') {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  const docBin = DOC_BIN.get(ext);
  if (docBin) return { kind: 'document', bin: docBin, canFingerprint: false };
  const kind = KIND_BY_EXT.get(ext);
  if (kind === 'video') return { kind, bin: videoBin(filename, folder), canFingerprint: false };
  if (kind === 'photo') {
    const bin = imageBin(filename, ext, folder);
    // Only ordinary photos are compared for look-alikes; stickers, GIFs and screenshots are not.
    return { kind, bin, canFingerprint: bin === 'Images/Photos' && !NO_DECODE.has(ext), canThumb: !NO_DECODE.has(ext) };
  }
  return null;
}
