# File Organizer: photo organizer and duplicate photo finder for Windows

<img src="public/icon.svg" alt="File Organizer logo" width="88" align="right">

**File Organizer** sorts years of messy photos, videos and documents into tidy folders **by date,
type or place**, and finds the **duplicate and similar photos** you don't need. It is a free
Windows app that runs **completely offline**: no account, no upload, no cloud. Every change can be
undone.

Made for the folders everyone has: old phone backups, `DCIM` and camera dumps, WhatsApp images,
downloads, and copies of copies.

**[⬇ Download for Windows](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-portable.zip)** (43 MB, Windows 10/11, no installation) · [All releases](https://github.com/ishangupta08/File-Organizer/releases)

![File Organizer sorting photos live: files fly from the sphere into folder cards for Images, Videos and Documents, with live counts of photos, videos, documents, duplicates and look-alikes](docs/screenshots/sorting-live.png)

## Features

### Organize photos and videos into folders
- **By date**: one folder per **year**, or **year then month** (`2018\05 May\IMG_1427.jpg`). The
  date comes from when the photo was taken (EXIF), a date in the file name (`IMG_20180512`,
  `WhatsApp Image 2020-05-12`), or the date the file was last changed.
- **By type**: `Images\Photos`, `Images\Screenshots`, `Images\Stickers`, `Images\GIFs`,
  `Images\Raw`, `Videos\Screen recordings`, `Documents\PDF`, `Documents\Word`, `Documents\Excel`, …
- **By place**: the country saved in a photo or video's GPS location (`Thailand\…`), found offline.
- **Two levels**: any two of these, such as `Thailand\2018\…` or `2018\Images\Photos\…`.
- Folders nested **any depth** are sorted in one go; move or copy; watch every file fly to its
  folder, or go as fast as possible. "Show each file" shows the plan and waits for your Start.

### Find duplicate photos and files
- Finds copies across **several folders and drives**: identical files (byte for byte) and the
  **same picture saved differently** (pixel for pixel), then compares the details (date taken,
  camera, location).
- Shows each set of copies with **large previews and every property**, differences in red.
- **Choose what to keep**: the oldest, the newest or the best quality, for every group at once or
  one by one. On a tie, the copy with the original name wins over "IMG - Copy.jpg" or "IMG (1).jpg".
- **Move the extra copies aside** (and put them back), or send them to the **Recycle Bin**. Save the
  list as a spreadsheet (CSV) and open it again later.

### Look-alike photos
While sorting, near-identical photos (bursts, edits, resized versions) are spotted and set aside
in a `Look-alikes` folder; exact duplicates go to `Duplicates`. Nothing is mixed in or lost.

| Sort a folder | Find duplicates |
|---|---|
| ![The Sort a folder screen: choose the folder to sort, where sorted files go, move or copy, and the folder layout (first by type, year or place, then inside by year, month, type or place)](docs/screenshots/sort-a-folder.png) | ![Find duplicates: two copies of the same photo side by side with large previews, one marked Keep and one Extra copy, and a Keep in every group choice of Oldest, Newest or Best quality](docs/screenshots/find-duplicates.png) |

![Sorting finished in dark mode: All copied, 106 files in 16 folders, with folder cards for photos, screenshots, stickers, GIFs, videos, PDF, Word, Excel, PowerPoint and text, plus Duplicates and Look-alikes set aside](docs/screenshots/sorted-dark-mode.png)

## Your files are safe
- **Nothing is deleted.** Files are moved or copied, never removed. The only exception is "Delete
  extra copies", which sends the copies you chose to the Recycle Bin, where you can restore them.
- **Everything can be undone.** Every move, copy and folder rename is written to a log *before* it
  happens, so **Put files back** restores everything exactly, even after a crash or a restart.
- **Private and offline.** No internet connection is used, ever: no account, no upload, no
  tracking. The app only listens on your own PC (`127.0.0.1`), and whole drives or Windows folders
  can't be sorted by mistake.

## Supported files
| Kind | Formats |
|---|---|
| Photos | JPG, JPEG, PNG, GIF, BMP, WebP, HEIC, HEIF, TIFF, and camera RAW (CR2, NEF, DNG, ARW, RAW) |
| Videos | MP4, MOV, AVI, MKV, 3GP, WMV, M4V, MTS, M2TS, MPG, MPEG, WebM, FLV |
| Documents | PDF, DOC, DOCX, ODT, RTF, XLS, XLSX, ODS, CSV, PPT, PPTX, ODP, TXT |

Other files (music, apps, …) are left where they are. HEIC and RAW photos are sorted by date and
checked for exact duplicates; previews and look-alike matching use the other picture formats.

## Download and start
1. **[Download File-Organizer-portable.zip](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-portable.zip)**.
2. Right-click it → **Extract All…** (it won't run from inside the zip).
3. Open the extracted folder and double-click **File Organizer.exe**. It opens in its own window;
   close the window to stop.

Needs Windows 10 or 11 (64-bit). Nothing to install, no admin rights, no internet. It is portable:
copy the folder to a USB stick or another PC. If Windows says **"Windows protected your PC"** (it
does for new programs that aren't signed by a company), click **More info → Run anyway**.

## FAQ
**Is it free?** Yes. It is open source under the [MIT license](LICENSE): free to use, copy, change
and share.

**Does it upload my photos anywhere?** No. It never connects to the internet; everything happens
on your PC.

**Can I undo a sort?** Yes. **Put files back** returns every file to where it was (or removes the
copies, if you copied), even after closing the app.

**Will it delete my duplicates?** Only if you choose "Delete extra copies", and then they go to the
Recycle Bin. Otherwise duplicates are moved into their own folder for you to look at.

**Does it work with external drives and USB sticks?** Yes, for sorting and finding duplicates.
Sending copies to the Recycle Bin works on internal drives only (USB sticks have no Recycle Bin);
move them aside instead.

**How does it know where a photo was taken?** From the GPS location saved in the photo or video by
your phone, matched to a country with a built-in offline map. Files without a location are sorted
by type instead.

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

This makes `dist\File Organizer\`, a portable folder (about 112 MB, Node included) and a zip of it.
To publish it as the download above, attach the zip to a new release:
`gh release create v1.x.y dist\File-Organizer-portable.zip --title "File Organizer 1.x.y"`
(keep the file name, so the Download link keeps working).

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
| `tools\` | The portable build and the source of `File Organizer.exe` |
| `docs\screenshots\` | The pictures in this README (made with the test folders) |

## License
[MIT](LICENSE) © 2026 ishangupta08
