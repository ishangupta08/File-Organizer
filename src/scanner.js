// Walks the folder to sort, at any depth, and lists every photo, video and document in it.
import fs from 'node:fs';
import path from 'node:path';
import { categorize } from './categories.js';
import { samePath } from './safety.js';
import { why } from './why.js';

// Iterative walk of `source`. Calls onFile(file) for every categorized file, onSkip(path) for
// other files, onError(message) for unreadable folders. Returns every folder (for tidying up) and file.
export async function scan(source, dest, { onFile = () => {}, onSkip = () => {}, onError = () => {} } = {}) {
  const folders = [];
  const files = [];
  const root = { id: 0, parentId: null, path: source };
  folders.push(root);
  const stack = [root];

  while (stack.length) {
    const folder = stack.pop();
    let entries;
    try {
      entries = await fs.promises.readdir(folder.path, { withFileTypes: true });
    } catch (e) {
      onError(`Couldn't open the folder ${folder.path}: ${why(e)}. Its files were left where they are.`);
      continue;
    }
    const subdirs = [];
    for (const ent of entries) {
      const full = path.join(folder.path, ent.name);
      // Junctions and symlinks report as symbolic links: never follow them.
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (ent.name.startsWith('.')) continue;
        if (dest && samePath(full, dest)) continue; // no dest when only looking for duplicates
        subdirs.push(full);
      } else if (ent.isFile()) {
        // Folder names below the source only, so a source called "Screenshots" doesn't decide everything.
        const cat = categorize(ent.name, path.relative(source, folder.path));
        if (!cat) { onSkip(full); continue; }
        let st;
        try { st = await fs.promises.stat(full); } catch (e) {
          onError(`Couldn't read ${full}: ${why(e)}. It was left where it is.`);
          continue;
        }
        const file = {
          id: files.length, folderId: folder.id, path: full, name: ent.name,
          size: st.size, mtimeMs: st.mtimeMs, ...cat,
        };
        files.push(file);
        onFile(file);
      }
    }
    // Reverse so the walk visits sub-folders in name order.
    for (const p of subdirs.reverse()) {
      const sub = { id: folders.length, parentId: folder.id, path: p };
      folders.push(sub);
      stack.push(sub);
    }
  }
  return { folders, files };
}
