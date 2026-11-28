// The country each photo or video was taken in, for the Place folder level. Offline: the world
// borders come with the country-coder package.
import { pool } from './hasher.js';
import { readMeta } from './exif.js';

// Shorter names for folders than the official ones.
const SHORT = {
  US: 'United States',
  CN: 'China',
};
// Places people think of apart from the country around them.
const OWN_FOLDER = new Set(['HK', 'MO']);

let coder = null;

// Country for a position, from world borders bundled with the app (no internet). null at sea.
function countryAt({ lat, lon }) {
  const loc = [lon, lat];
  const t = coder.feature(loc, { level: 'territory' });
  if (t && OWN_FOLDER.has(t.properties.iso1A2)) return t.properties.nameEn;
  const c = coder.feature(loc);
  if (!c) return null;
  return SHORT[c.properties.iso1A2] || c.properties.nameEn;
}

// Sets file.place (a country name) on every photo and video that recorded where it was taken.
// Files without a location keep file.place = null.
export async function findPlaces(files) {
  coder ??= await import('@rapideditor/country-coder');
  await pool(files, 8, async f => {
    f.place = null;
    if (f.kind !== 'photo' && f.kind !== 'video') return;
    const { gps } = await readMeta(f);
    if (gps) f.place = countryAt(gps);
  });
}
