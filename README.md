# File Organizer

A Windows app that tidies years of photos, videos and documents, and finds the copies you don't need.
It runs entirely on your PC: no internet, no account, no upload.

<img src="public/icon.svg" alt="" width="96">

## Download

**[⬇ Download File Organizer for Windows](https://github.com/ishangupta08/File-Organizer/releases/latest/download/File-Organizer-portable.zip)** (zip, 43 MB) · [all versions](https://github.com/ishangupta08/File-Organizer/releases)

1. Right-click the downloaded zip → **Extract All…** (it won't run from inside the zip).
2. Open the extracted folder and double-click **File Organizer.exe**. It opens in its own window.
3. To stop, close the window.

Needs Windows 10 or 11 (64-bit). Nothing to install, no admin rights, no internet.
If Windows says **"Windows protected your PC"** (it does for new programs not signed by a company),
click **More info → Run anyway**.

## What it does

**Sort a folder.** Point it at a messy folder (nested as deep as you like) and choose where the
sorted files go. It puts every photo, video and document into folders:

- **by type**: `Images\Photos`, `Images\Screenshots`, `Videos\Screen recordings`, `Documents\PDF`, …
- **by year**, **by year then month**, or **by place** (the country saved in a photo or video),
- or any two of these, for example `Thailand\2018\IMG_1427.jpg`.

Duplicates and look-alike photos are set aside in their own folders, never mixed in. You can
move or copy, and watch every file fly to its folder, or go as fast as possible.
With "Show each file" it first shows the plan and waits for you to press Start.

**Find duplicates.** Add several folders. It finds copies by comparing the files themselves
(byte for byte, or pixel for pixel when a picture was saved differently) and their details
(date taken, camera, place). Every copy is shown with a large preview and all its properties,
with the differences in red. Then choose what to keep, for every group at once or one by one:
the oldest, the newest, or the best quality. You can save the list and open it again later,
move the extra copies aside, or send them to the Recycle Bin.

## Your files are safe

- **Nothing is deleted.** Files are moved or copied, never removed. The only exception is
  "Delete extra copies", which sends copies you chose to the Recycle Bin, where you can restore them.
- **Everything can be undone.** Every move, copy and folder rename is written to a log *before*
  it happens, so **Put files back** restores everything exactly, even after a crash or restart.
- **Offline.** No internet connection is used, ever. The app only listens on your own PC
  (`127.0.0.1`), and drives or Windows folders can't be sorted by mistake.

## Run it from the code

For developers. (To just use the app, [download it](#download) instead.)
You need **Windows 10 or 11** and **[Node.js](https://nodejs.org) 18.17 or later** (developed on Node 24).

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
Start it with **`File Organizer.exe`**: it opens in its own window and needs nothing installed.
Copy the folder to any Windows PC. To publish it as the download above, attach the zip to a new
release: `gh release create v1.x.y dist\File-Organizer-portable.zip --title "File Organizer 1.x.y"`
(keep the file name, so the Download link keeps working).

## Test it

The tests use made-up test folders, never your own files. Close File Organizer first (the tests need port 4317).

```powershell
npm test
```

This sorts a test folder in every layout, moving and copying (20 runs), checks every file
byte for byte, undoes, and checks again. More checks:

| Command | What it checks |
|---|---|
| `powershell -File test\cancel.ps1` | Cancel at "Ready to sort" leaves everything untouched |
| `powershell -File test\interrupt.ps1` | Undo still works after the app is killed mid-sort |
| `powershell -File test\rename.ps1` | Renaming a sorted folder, then Undo |
| `node test/dups.mjs` | Finding duplicates, moving extras aside and putting them back |

## Inside

| Folder | What's there |
|---|---|
| `server.js` | The local web server and its API |
| `src\` | Finding files, dates and places, duplicates and look-alikes, planning, moving, Undo |
| `public\` | The page: start form, live sort, folder cards, duplicate list, styles, logo |
| `test\` | The test folder maker, checker and test scripts |
| `tools\` | The portable build and the source of `File Organizer.exe` |

Built with [Express](https://expressjs.com), [sharp](https://sharp.pixelplumbing.com) (pictures)
and [country-coder](https://github.com/rapideditor/country-coder) (places, offline).
Every function in the code has a short comment saying what it does and why.
