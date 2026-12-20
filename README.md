# File Organizer: free photo organizer and duplicate photo finder for Windows

<img src="public/icon.svg" alt="File Organizer logo" width="88" align="right">

**Your photos, finally in order.**

File Organizer is a free Windows app that sorts photos, videos and documents into folders by
date, type or place, and finds duplicate and similar photos. Point it at a messy folder (an old
phone backup, a `DCIM` camera dump, WhatsApp images, years of downloads) and it pulls every file
out of every folder inside, then files them as `2018\05 May`, `Images\Screenshots` or `Thailand`.

It works offline, never deletes a file while sorting, and Undo puts everything back.

**[⬇ Download the installer](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-Setup.exe)** (43 MB, Windows 10 and 11) · **[⬇ Portable zip](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-portable.zip)** (no install) · [All releases](https://github.com/ishangupta08/File-Organizer/releases)

![File Organizer sorting photos live: thumbnails move from a sphere into folder cards for Images, Videos and Documents, with counts of photos, videos, documents, duplicates and look-alikes](docs/screenshots/sorting-live.png)

## Key features
- **Sort photos by date.** Year or year and month folders, using the date the photo was taken
  (EXIF), a date in the file name, or the file's own date.
- **Sort by type or place.** Photos, screenshots, stickers, GIFs, RAW, videos, screen recordings,
  PDF, Word, Excel. Or by country, from the GPS location saved in the photo.
- **Find duplicate photos** across several folders and drives, including the same picture saved
  as a different format. Compare copies side by side, with the differences in red.
- **Set aside similar photos.** Bursts, edits and resized versions go to a `Look-alikes` folder
  for you to check.
- **See the result first.** With "Show each file", a folder tree shows the folders you will get and
  how many files go in each, before anything moves.
- **Undo everything.** Every move is logged first, so **Put files back** works even after a crash
  or restart.
- **Private.** No account, no upload, no internet. Your photos never leave your PC.
- **Free and open source**, with no trial, no limits and no ads.

## How to use it
1. Open File Organizer and choose **Sort a folder** or **Find duplicates**.
2. Pick the folder with your photos, and where the sorted files should go.
3. Choose Move or Copy and how to make the folders (by date, type or place).
4. Press **Start sorting** and watch each file go to its folder.

Not happy with the result? Press **Put files back** on the start page.

## A free alternative to paid photo tools
Paid apps such as PhotoMove, Duplicate Photos Fixer Pro, Easy Duplicate Finder and Duplicate
Photo Cleaner each do part of this job: sorting photos into date folders, or finding duplicate
images. File Organizer does both in one free app, and works fully offline.

## Features in detail

### Sort photos by date, type or place
- **By date.** One folder per year, or year then month (`2018\05 May\IMG_1427.jpg`). The date
  comes from when the photo was taken (EXIF), from a date in the file name (`IMG_20180512`,
  `WhatsApp Image 2020-05-12`), or else from when the file was last changed.
- **By type.** `Images\Photos`, `Images\Screenshots`, `Images\Stickers`, `Images\GIFs`,
  `Images\Raw`, `Videos\Screen recordings`, `Documents\PDF`, `Documents\Word`,
  `Documents\Excel` and so on.
- **By place.** The country from the photo's or video's GPS location (`Thailand\…`), looked up
  with a map built into the app.
- **Two levels.** Any two of these, such as `Thailand\2018\…` or `2018\Images\Photos\…`.

Folders inside folders, at any depth, are sorted in one go. You can move the files or copy them.
With "Show each file" you first see the finished folders as a tree, with how many files each one
will get, and nothing happens until you press Start; then you
can watch each file go to its folder. You can stop at any time from the logo at the top left.
Need a new folder for the sorted files? Make it from the folder picker with **New folder**.

![Ready to copy: a folder tree shows Sorted photos with Images, Photos, Duplicates, Look-alikes, Screenshots, Stickers and Videos, how many files each folder will get, and the Start copying and Cancel buttons](docs/screenshots/folder-tree.png)

### Find duplicate photos and files
- Finds copies across several folders and drives: files that are identical byte for byte, and the
  same picture saved in a different format (identical pixels).
- Shows each set of copies side by side with large previews and every detail (date taken, camera,
  location), with the differences in red.
- You choose what to keep: the oldest, the newest or the best quality, for all sets at once or
  one set at a time. When two copies tie, the one with the original name beats "IMG - Copy.jpg"
  and "IMG (1).jpg".
- Extra copies can be moved to a folder of their own (and put back later) or sent to the Recycle
  Bin. The list can be saved as a CSV file and opened again later.

### Set aside look-alike photos
While sorting, near-identical photos (bursts, edits, resized versions) go to a `Look-alikes`
folder and exact copies go to `Duplicates`, so you can check them before deleting anything.

| Sort a folder | Find duplicates |
|---|---|
| ![The start page: the headline Your photos, finally in order, four promises (sorting never deletes a file, Undo puts every file back, Copy leaves your folders as they are, works offline), and the Sort a folder form: folder to sort, where sorted files go, move or copy, and how to make folders](docs/screenshots/sort-a-folder.png) | ![Find duplicates: two copies of the same photo side by side with large previews, labelled Keep and Extra copy, and a choice of Oldest, Newest or Best quality for every group](docs/screenshots/find-duplicates.png) |

![Sorting finished in dark mode: All copied, 106 files in 16 folders, with folder cards for photos, screenshots, stickers, GIFs, videos, PowerPoint, Word and text files, each with an Open button, plus Duplicates set aside](docs/screenshots/sorted-dark-mode.png)

The app has a light and a dark look. It follows your Windows setting, or you can pick one with the
switch at the top right.

## Is it safe for my photos?
- **Sorting never deletes a file.** Files are moved or copied, never removed. The one exception is
  "Delete extra copies" in Find duplicates, which sends the copies you picked to the Recycle Bin,
  where you can restore them.
- **Undo works even after a restart.** Every move, copy and folder rename is written to a log
  before it happens. **Put files back** uses that log to return every file to where it was, even
  after a crash.
- **Copy mode leaves your folders untouched.** Choose Copy and the originals stay exactly as they
  are.
- **Offline and private.** The app never connects to the internet: no account, no upload, no
  tracking. It runs only on your own PC (`127.0.0.1`), and it won't sort a whole drive or a
  Windows system folder by mistake.

## Supported file types
| Kind | Formats |
|---|---|
| Photos | JPG, JPEG, PNG, GIF, BMP, WebP, HEIC, HEIF, TIFF, and camera RAW (CR2, NEF, DNG, ARW, RAW) |
| Videos | MP4, MOV, AVI, MKV, 3GP, WMV, M4V, MTS, M2TS, MPG, MPEG, WebM, FLV |
| Documents | PDF, DOC, DOCX, ODT, RTF, XLS, XLSX, ODS, CSV, PPT, PPTX, ODP, TXT |

Other files (music, programs and so on) stay where they are. HEIC and RAW photos are sorted by
date and checked for exact copies; previews and look-alike matching use the other picture formats.

## Download and install
There are two downloads. Both are the same app; pick one.

**Installer (easiest).** [Download File-Organizer-Setup.exe](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-Setup.exe) and
double-click it. It installs File Organizer just for you (no admin rights needed) and adds
shortcuts to the desktop and the Start menu. To update later, run the new installer: your
settings and Undo stay. To remove it, go to **Settings > Apps > Installed apps** and choose
**File Organizer > Uninstall**. Your photos and sorted folders stay where they are.

**Portable zip (no install).** [Download File-Organizer-portable.zip](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-portable.zip),
right-click it and choose **Extract All…** (it won't run from inside the zip), then double-click
**File Organizer.exe** in the extracted folder. Nothing is installed, so you can keep the folder on
a USB stick or copy it to another PC. To remove it, delete the folder.

Either way it opens in its own window; close the window to quit. It needs Windows 10 or 11 (64-bit)
and no internet. Windows may say **"Windows protected your PC"**, as it does for any new program
that isn't signed by a company: click **More info**, then **Run anyway**.

## Questions
**Is it free?** Yes. It's open source under the [MIT license](LICENSE), free to use, copy, change
and share.

**Does it upload my photos?** No. It never connects to the internet. Everything happens on your PC.

**Can I undo a sort?** Yes. **Put files back** returns every file to where it was (or removes the
copies, if you copied), even after you close the app.

**Can I stop a sort halfway?** Yes. Click the logo at the top left and choose **Stop sorting**.
Files already moved stay in their new folders, and **Put files back** on the start page returns
them. Stopping a duplicate check changes nothing.

**Will it delete my duplicates?** Only if you choose "Delete extra copies", and then they go to the
Recycle Bin. Otherwise duplicates are moved into a folder of their own for you to look through.

**Does it work with external hard drives and USB sticks?** Yes, for sorting and for finding
duplicates. Sending copies to the Recycle Bin works on internal drives only (USB sticks have no
Recycle Bin), so move them aside instead.

**How does it know where a photo was taken?** From the GPS location your phone saved in the photo
or video, matched to a country with a map built into the app. Files without a location are sorted
by type instead.

**Is there a free alternative to PhotoMove or Duplicate Photos Fixer?** Yes, File Organizer sorts
photos into date folders and finds duplicate and similar photos, for free and offline.

**Does it work on Mac or Linux?** No, it is made for Windows 10 and 11.

## For developers
Built with Node.js and [Express](https://expressjs.com), [sharp](https://sharp.pixelplumbing.com)
(pictures) and [country-coder](https://github.com/rapideditor/country-coder) (places, offline).
Every function in the code has a short comment saying what it does and why.

### Run from the code
You need Windows 10 or 11 and [Node.js](https://nodejs.org) 18.17 or later (developed on Node 24).

```powershell
npm install
npm start
```

It opens in your browser at `http://127.0.0.1:4317`.

### Build the Windows program
```powershell
npm run package
```

This makes `dist\File Organizer\`, a portable folder (about 114 MB, Node included), a zip of it, and
`File-Organizer-Setup.exe`, an installer with the zip inside (built from `tools\setup.cs`). To publish
them as the downloads above, attach both to a new release:
`gh release create v1.x.y dist\File-Organizer-Setup.exe dist\File-Organizer-portable.zip --title "File Organizer 1.x.y"`
(keep the file names, so the Download links keep working).

### Test it
The tests use made-up test folders, never your own files. Close File Organizer first (the tests
need port 4317).

```powershell
npm test
```

This sorts a test folder in every layout, moving and copying (20 runs), checks every file byte for
byte, undoes, and checks again. More checks:

| Command | What it checks |
|---|---|
| `powershell -File test\cancel.ps1` | Cancel at "Ready to sort" leaves everything untouched |
| `powershell -File test\interrupt.ps1` | Undo still works after the app is killed mid-sort |
| `powershell -File test\rename.ps1` | Renaming a sorted folder, then Undo |
| `node test/dups.mjs` | Finding duplicates, moving extras aside and putting them back |

### Inside
| Path | What's there |
|---|---|
| `server.js` | The local web server and its API |
| `src\` | Finding files, dates and places, duplicates and look-alikes, planning, moving, Undo |
| `public\` | The page: start form, live sort, folder cards, duplicate list, styles, logo |
| `test\` | The test folder maker, checker and test scripts |
| `tools\` | The build, and the source of `File Organizer.exe` and the installer |
| `docs\screenshots\` | The pictures in this README (made with the test folders) |

## License
[MIT](LICENSE) © 2026 ishangupta08
