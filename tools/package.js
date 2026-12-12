// npm run package → dist\File Organizer\ (portable, offline, with its own node.exe and a
// "File Organizer.exe" to start it), a zip of it, and File-Organizer-Setup.exe (the zip inside an installer).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'File Organizer');
const ZIP = path.join(DIST, 'File-Organizer-portable.zip');
const SETUP = path.join(DIST, 'File-Organizer-Setup.exe');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const COPY = ['server.js', 'package.json', 'package-lock.json', 'src', 'public', 'node_modules'];
// The C# compiler that ships with Windows (.NET Framework 4), for the small launcher .exe.
const CSC = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

const README = `File Organizer - portable, works fully offline.

1. Copy this whole folder anywhere (USB stick, another PC). Keep all files together.
2. Double-click "File Organizer.exe". The File Organizer window opens.
3. To stop, close that window.

Requirements: Windows 10 or 11, 64-bit. No internet, no installation, no admin rights needed.
Nothing leaves this PC: the app only listens on 127.0.0.1.
`;

// What the portable app needs at run time, loaded with its own node.exe from inside the folder.
const SELF_CHECK = `
await import('express');
const cc = await import('@rapideditor/country-coder');
if (cc.feature([100.5, 13.75]).properties.nameEn !== 'Thailand') throw new Error('country lookup');
const sharp = (await import('sharp')).default;
await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).png().toBuffer();
console.log('SELF-CHECK OK');
`;

// Total size in bytes of a file, or of a folder and everything in it.
function sizeOf(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.size;
  return fs.readdirSync(p).reduce((n, e) => n + sizeOf(path.join(p, e)), 0);
}
const mb = n => `${(n / 1048576).toFixed(1)} MB`;

fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(ZIP, { force: true });
fs.rmSync(SETUP, { force: true });
fs.mkdirSync(path.join(OUT, 'runtime'), { recursive: true });

for (const item of COPY) {
  await fs.promises.cp(path.join(ROOT, item), path.join(OUT, item), { recursive: true });
}
fs.copyFileSync(process.execPath, path.join(OUT, 'runtime', 'node.exe'));
fs.writeFileSync(path.join(OUT, 'README.txt'), README.replace(/\n/g, '\r\n'));
// The .exe's icon: public/icon.svg as an .ico holding PNG images (fine for Windows Vista and later).
const sizes = [16, 32, 48, 256];
const pngs = await Promise.all(sizes.map(s => sharp(path.join(ROOT, 'public', 'icon.svg'), { density: 400 }).resize(s, s).png().toBuffer()));
const ico = Buffer.alloc(6 + 16 * sizes.length);
ico.writeUInt16LE(1, 2);            // type: icon
ico.writeUInt16LE(sizes.length, 4); // number of images
let offset = ico.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  ico[e] = s % 256; ico[e + 1] = s % 256; // 0 means 256
  ico.writeUInt16LE(1, e + 4);       // colour planes
  ico.writeUInt16LE(32, e + 6);      // bits per pixel
  ico.writeUInt32LE(pngs[i].length, e + 8);
  ico.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
const icoPath = path.join(DIST, 'icon.ico');
fs.writeFileSync(icoPath, Buffer.concat([ico, ...pngs]));
// winexe: a Windows program with no console window of its own.
execFileSync(CSC, ['/nologo', '/optimize', '/target:winexe', '/r:System.Windows.Forms.dll', `/win32icon:${icoPath}`,
  `/out:${path.join(OUT, 'File Organizer.exe')}`, path.join(ROOT, 'tools', 'launcher.cs')], { stdio: 'inherit' });

const check = execFileSync(path.join(OUT, 'runtime', 'node.exe'), ['--input-type=module', '-e', SELF_CHECK], {
  cwd: OUT,
  env: { SystemRoot: process.env.SystemRoot, PATH: `${process.env.SystemRoot}\\System32` }, // no installed Node in sight
  encoding: 'utf8',
}).trim();
if (check !== 'SELF-CHECK OK') {
  console.error(`Self-check failed: ${check}`);
  process.exit(1);
}
console.log(check);

execFileSync('powershell.exe', ['-NoProfile', '-Command',
  `Compress-Archive -Path '${OUT.replace(/'/g, "''")}' -DestinationPath '${ZIP.replace(/'/g, "''")}'`], { stdio: 'inherit' });

// The installer: tools/setup.cs built twice, first as the uninstaller (no zip inside), then as
// Setup with the zip and the uninstaller inside it. version.cs gives both the app's version.
const versionCs = path.join(DIST, 'version.cs');
const uninstaller = path.join(DIST, 'uninstall.exe');
fs.writeFileSync(versionCs, `using System.Reflection;
[assembly: AssemblyProduct("File Organizer")]
[assembly: AssemblyTitle("File Organizer Setup")]
[assembly: AssemblyVersion("${VERSION}")]
[assembly: AssemblyFileVersion("${VERSION}")]
static class AppVersion { public const string Text = "${VERSION}"; }
`);
const csc = (out, extra) => execFileSync(CSC, ['/nologo', '/optimize', '/target:winexe', '/r:System.Windows.Forms.dll',
  '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', `/win32icon:${icoPath}`, ...extra,
  `/out:${out}`, path.join(ROOT, 'tools', 'setup.cs'), versionCs], { stdio: 'inherit' });
csc(uninstaller, []);
csc(SETUP, [`/resource:${ZIP},app.zip`, `/resource:${uninstaller},uninstall.exe`]);
for (const f of [icoPath, versionCs, uninstaller]) fs.rmSync(f);

console.log(`Folder: ${OUT} (${mb(sizeOf(OUT))})`);
console.log(`Zip:    ${ZIP} (${mb(sizeOf(ZIP))})`);
console.log(`Setup:  ${SETUP} (${mb(sizeOf(SETUP))})`);
