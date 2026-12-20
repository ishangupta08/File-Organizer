// Controls: setup form, folder picker, Start/Undo, live events, the number strip, the ending, theme.
(function () {
  const TOKEN = document.querySelector('meta[name=token]').content;
  const $ = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The browser's own animations; none when Windows is set to reduce motion.
  const anim = (el, frames, ms) => { if (!reduced) el.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
  const POP_IN = [{ opacity: 0, scale: '0.96' }, { opacity: 1, scale: '1' }];
  const n = v => (v || 0).toLocaleString();
  const plural = (v, one, many) => `${n(v)} ${v === 1 ? one : many}`;

  const chosen = { source: '', dest: '' };
  let counts = {};
  let runMode = 'move';
  let runSpeed = 'watch';

  const STOPPED = 'File Organizer has stopped. Start it again from its window.';
  // Sends a POST with this page's token (the server refuses POSTs without it) and returns the JSON
  // reply. If the server does not answer, the reply is { ok: false, error: STOPPED }.
  async function post(url, body) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Token': TOKEN },
        body: JSON.stringify(body || {}),
      });
      return await r.json();
    } catch { return { ok: false, error: STOPPED }; }
  }
  const radio = name => document.querySelector(`input[name=${name}]:checked`).value;
  const setState = s => { document.body.dataset.state = s; };

  // ---------- Theme: Light, Dark, or the same as Windows (the default) ----------
  let theme = 'system';
  try { theme = localStorage.getItem('fo-theme') || 'system'; } catch { /* private window */ }
  // Applies the chosen theme (CSS follows Windows when none is set) and ticks its option.
  function applyTheme() {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    document.querySelector(`input[name=theme][value=${theme}]`).checked = true;
  }
  document.querySelectorAll('input[name=theme]').forEach(r => r.addEventListener('change', () => {
    theme = r.value;
    try { localStorage.setItem('fo-theme', theme); } catch { /* ignore */ }
    applyTheme();
  }));
  applyTheme();

  // Asks before an action that changes files: resolves true for the action's button, false for
  // the other button or Esc. danger paints the button red (deleting); cancel names the other button.
  function ask(title, text, ok, danger = false, cancel = 'Cancel') {
    const d = $('ask');
    $('ask-title').textContent = title;
    $('ask-text').textContent = text;
    $('ask-ok').textContent = ok;
    $('ask-no').textContent = cancel;
    $('ask-ok').className = `btn ${danger ? 'danger' : 'primary'}`;
    d.returnValue = '';
    d.showModal();
    return new Promise(done => d.addEventListener('close', () => done(d.returnValue === 'yes'), { once: true }));
  }
  // The number strip's labels get the same kind icons as the folder cards.
  document.querySelectorAll('.strip i.k').forEach(i => i.replaceWith(Viz.icon(i.classList[1])));

  // ---------- Folder picker ----------
  const dlg = $('picker');
  let pickFor = null, pickPath = null, pickParent = null;

  // Shows an error line in the folder picker, or hides it when msg is empty.
  function pickerError(msg) {
    $('picker-error').textContent = msg || '';
    $('picker-error').hidden = !msg;
  }

  // Fills the folder picker with one button per drive or folder, or a note when there are none.
  function renderList(items, empty) {
    const ul = $('picker-list');
    ul.replaceChildren();
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = empty;
      ul.append(li);
      return;
    }
    for (const it of items) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      if (it.drive) b.className = 'drive';
      b.append(Object.assign(document.createElement('span'), { textContent: it.name }));
      b.addEventListener('click', () => browse(it.path));
      li.append(b);
      ul.append(li);
    }
    ul.scrollTop = 0;
  }

  // Opens a folder in the picker: asks the server for its sub-folders and lists them.
  async function browse(p) {
    pickerError('');
    if (!p) {
      pickPath = null;
      $('picker-path').textContent = 'This PC';
      $('picker-up').disabled = true;
      $('picker-select').disabled = true;
      $('picker-new-show').disabled = true; // no new folder among the drives
      const drives = await (await fetch('/api/drives')).json();
      renderList(drives.map(d => ({ name: d, path: d, drive: true })), 'No drives found.');
      return;
    }
    const r = await fetch('/api/list?path=' + encodeURIComponent(p));
    const data = await r.json();
    if (!r.ok) { pickerError(data.error); return; }
    pickPath = data.path;
    pickParent = data.parent;
    $('picker-path').textContent = data.path;
    $('picker-path').title = data.path;
    $('picker-up').disabled = false;
    $('picker-select').disabled = false;
    $('picker-new-show').disabled = false;
    renderList(data.folders, 'No folders inside this one.');
  }

  // The folder above a path, or null at the top of a drive.
  function parentOf(p) {
    const i = p.replace(/\\+$/, '').lastIndexOf('\\');
    return i <= 2 ? p.slice(0, 3) : p.slice(0, i);
  }

  // Opens the folder picker for one job: "source", "dest", "dups" (a folder to check) or "aside" (for extra copies).
  function openPicker(which) {
    pickFor = which;
    $('picker-title').textContent = which === 'source' ? 'Choose the folder to sort'
      : which === 'dups' ? 'Add a folder to check for duplicates'
        : which === 'aside' ? 'Choose where the extra copies go' : 'Choose where the sorted files go';
    // A new folder only where files go; the "New folder" button shows the name box.
    $('picker-new-show').hidden = which !== 'dest' && which !== 'aside';
    $('picker-new').hidden = true;
    $('new-folder').value = '';
    // For duplicates, start next to the last folder added (they are often side by side).
    // For extra copies, start next to the first folder checked.
    const cur = which === 'dups' ? (dupFolders.length ? parentOf(dupFolders[dupFolders.length - 1]) : '')
      : which === 'aside' ? (dupFolders.length ? parentOf(dupFolders[0]) : '') : chosen[which];
    dlg.showModal();
    browse(cur && which === 'dest' && !/^[A-Z]:\\$/i.test(cur) ? parentOf(cur) : cur || null);
  }

  $('picker-up').addEventListener('click', () => browse(pickParent));
  $('picker-new-show').addEventListener('click', () => {
    $('picker-new').hidden = false;
    $('picker-new-show').hidden = true;
    $('new-folder').focus();
  });
  $('picker-select').addEventListener('click', () => {
    let p = pickPath;
    if (pickFor === 'dups') { addDupFolder(p); dlg.close(); return; }
    if (pickFor === 'dest' || pickFor === 'aside') {
      const name = $('new-folder').value.trim();
      if (name) {
        if (/[<>:"/\\|?*]/.test(name) || /^\.+$/.test(name)) {
          pickerError('A folder name can’t contain < > : " / \\ | ? *');
          return;
        }
        p = p.replace(/\\+$/, '') + '\\' + name;
      }
    }
    if (pickFor === 'aside') { dlg.close(); moveExtras(p); return; }
    chosen[pickFor] = p;
    const out = $(pickFor);
    out.textContent = p;
    out.title = p;
    out.classList.remove('empty');
    dlg.close();
    updateStart();
  });
  document.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => openPicker(b.dataset.pick)));

  // "Start sorting" works only once both folders are chosen.
  function updateStart() {
    $('start').disabled = !(chosen.source && chosen.dest);
    setupError('');
  }

  // Shows an error line under the start form, or hides it when msg is empty.
  function setupError(msg) {
    const el = $('setup-error');
    el.textContent = msg || '';
    el.hidden = !msg;
    if (msg) anim(el, ['0', '-6px', '6px', '-3px', '3px', '0'].map(x => ({ translate: `${x} 0` })), 350); // a small "no" shake
  }

  const MODE_HELP = {
    move: 'The files move out of the old folders. Folders that become empty are removed.',
    copy: 'Your old folders do not change. The drive needs space for a second copy of each file.',
  };
  document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => {
    $('mode-help').textContent = MODE_HELP[radio('mode')];
  }));

  // ---------- Folder levels: first by, then inside by ----------
  const EXAMPLE = { type: 'Images\\Photos', year: '2018', month: '05 May', place: 'Thailand' };
  const layout = () => [radio('first'), radio('second')].filter(Boolean).join('-');

  // Only sensible sub-folders: not the same as the first level, and month only inside a year.
  function updateLevels() {
    const first = radio('first');
    for (const r of document.querySelectorAll('input[name=second]')) {
      r.disabled = r.value === first || (r.value === 'month' && first !== 'year');
      if (r.disabled && r.checked) document.querySelector('input[name=second][value=""]').checked = true;
    }
    const second = radio('second');
    const levels = [first, second].filter(Boolean);
    const year = levels.includes('year'), place = levels.includes('place');
    // The example on its own line, then at most two short lines of notes: the box keeps one height
    // whatever is chosen (styles.css reserves three lines).
    const example = `For example ${levels.map(l => EXAMPLE[l]).join('\\')}\\IMG_1427.jpg`;
    const noPlace = first === 'place' ? 'sorted by type' : 'kept one folder up';
    const note =
      year && place ? `Place: the country saved in a photo or video. Date: when it was taken, a date in its name, or last change. No location: ${noPlace}.`
        : place ? `The place is the country saved in a photo or video. Files with no location are ${noPlace}.`
          : second === 'month' ? 'The date is when a photo was taken or a date in its name. Files with only a "last changed" date stay in the year folder.'
            : year ? `${second ? '' : "A year's photos, videos and documents go together. "}The date is when a photo was taken, a date in its name, or else the date last changed.`
              : '';
    $('layout-help').textContent = note ? `${example}\n${note}` : example;
  }
  document.querySelectorAll('input[name=first], input[name=second]').forEach(r => r.addEventListener('change', updateLevels));
  updateLevels();

  // ---------- Running view ----------
  // Remembers whether this run moves or copies, and names the buttons and the number to match.
  function setRunMode(m) {
    runMode = m === 'copy' ? 'copy' : 'move';
    $('undo').textContent = runMode === 'copy' ? 'Remove the copies' : 'Put files back';
    $('done-label').textContent = runMode === 'copy' ? 'Copied' : 'Sorted';
  }

  // Tells screen readers what changed, without moving focus.
  function announce(text) { $('announce').textContent = text; }

  // When the control that had focus disappears, put focus somewhere that says where we are.
  function keepFocus(target) {
    const a = document.activeElement;
    if (!a || a === document.body || a.offsetParent === null) target.focus();
  }

  // From the start form to the live sort: shows the stepper and the number strip.
  function enterRunning() {
    if (document.body.dataset.state === 'running') return;
    setState('running');
    hideFinale();
    hideReady();
    $('rail').hidden = false;
    $('strip').hidden = false;
    keepFocus($('rail'));
  }

  // Back to the start form after a sort ends, is undone or is cancelled.
  function leaveRunning() {
    setState('idle');
    $('rail').hidden = true;
    $('strip').hidden = true;
    $('progress').hidden = true;
    hideFinale();
    hideReady();
    setPhase(null);
    Viz.reset();
    setCounts(ZERO);
    updateStart();
    fetch('/api/status').then(r => r.json()).then(s => showLastRun(s.canUndo, s.undoMode)).catch(() => {});
    $('setup-title').focus();
    anim($('setup'), [{ opacity: 0, translate: '0 -12px' }, { opacity: 1, translate: '0 0' }], 300);
  }

  const ZERO = { found: 0, photo: 0, video: 0, document: 0, folders: 0, moved: 0, duplicates: 0, similar: 0, skipped: 0, errors: 0 };

  $('setup').addEventListener('submit', async ev => {
    ev.preventDefault();
    if ($('start').disabled) return;
    $('start').disabled = true;
    quitting = false;
    // Clear before posting: on small folders the scan events can arrive before the reply does.
    Viz.reset();
    setRunMode(radio('mode'));
    runSpeed = radio('speed');
    setCounts(ZERO);
    const r = await post('/api/start', { source: chosen.source, dest: chosen.dest, speed: radio('speed'), mode: radio('mode'), layout: layout() });
    if (!r.ok) { setupError(r.error); $('start').disabled = false; return; }
    enterRunning();
  });

  $('new-run').addEventListener('click', leaveRunning);

  // ---------- "Show each file": the plan, then the user's go ----------
  let planned = { cards: [], dest: '' }; // the last plan sent: every folder with its count, and where they go
  const TREE_OPEN_MAX = 20; // a plan with more folders than this starts with only its first one open

  // Draws the planned folders as they will look in File Explorer, so the user sees the result before
  // anything moves. A folder with folders inside opens and closes; its number includes those inside.
  function drawTree() {
    // The top row is the sorted-files folder: its own name, with the full path on hover.
    const root = { name: planned.dest.split('\\').filter(Boolean).pop(), path: planned.dest, total: 0, kids: new Map() };
    for (const c of planned.cards) {
      let node = root;
      node.total += c.total;
      for (const name of c.key.split('\\')) {
        if (!node.kids.has(name)) node.kids.set(name, { name, total: 0, kids: new Map() });
        node = node.kids.get(name);
        node.total += c.total;
      }
    }
    // One folder: its row, and below it the folders inside.
    const row = (node, open) => {
      const line = el(node.kids.size ? 'summary' : 'div', 'tree-row');
      const name = el('span', 'tree-name', node.name);
      name.title = node.path || node.name;
      line.append(name, el('span', 'tree-count', plural(node.total, 'file', 'files')));
      if (!node.kids.size) return line;
      const box = el('details');
      const list = el('ul');
      const small = planned.cards.length <= TREE_OPEN_MAX;
      [...node.kids.values()].forEach((kid, i) => {
        const li = el('li');
        li.append(row(kid, small || i === 0));
        list.append(li);
      });
      box.open = open;
      box.append(line, list);
      return box;
    };
    $('tree').replaceChildren(row(root, true));
    $('tree').scrollTop = 0;
  }

  function showReady(c) {
    const copy = runMode === 'copy';
    const s = [];
    if (c.skipped) s.push(`${plural(c.skipped, 'file of another kind stays', 'files of other kinds stay')} where ${c.skipped === 1 ? 'it is' : 'they are'}.`);
    if (c.errors) s.push(`${plural(c.errors, 'file', 'files')} couldn't be read; the list of changes will say which.`);
    $('ready-title').textContent = copy ? 'Ready to copy' : 'Ready to sort';
    $('ready-sub').textContent = `${plural(c.found, 'file', 'files')} will go into ${plural(Viz.planned(), 'folder', 'folders')}.`;
    $('ready-text').textContent = s.join(' ');
    $('ready-text').hidden = !s.length;
    $('go').textContent = copy ? 'Start copying' : 'Start moving';
    drawTree();
    $('ready-hint').textContent = `Nothing has been ${copy ? 'copied' : 'moved'} yet.`;
    $('go').disabled = $('cancel').disabled = false;
    showPanel($('ready'), $('ready-title'),
      `${$('ready-title').textContent}. ${$('ready-sub').textContent} Press ${$('go').textContent} when you are ready.`);
  }
  // Hides "Ready to sort". panelTurn++ stops a panel that is still waiting to appear from showing.
  function hideReady() { $('ready').hidden = true; panelTurn++; }

  // A message in the sphere's place appears only once the sphere has faded away, never on top of it.
  let panelTurn = 0;
  // Shows a panel where the sphere was, once the sphere has faded, then moves focus to it and reads it out.
  async function showPanel(panel, heading, said) {
    const turn = ++panelTurn;
    await Viz.hideBall();
    if (turn !== panelTurn) return; // hidden or replaced while the sphere faded
    panel.hidden = false;
    anim(panel, POP_IN, 380);
    heading.focus(); // keyboard users start from it; the heading is read out on focus
    announce(said);
  }

  // The answer to "Ready to sort": start = true starts moving or copying, false cancels.
  async function answer(start) {
    $('go').disabled = $('cancel').disabled = true;
    const r = await post('/api/go', { start });
    if (!r.ok) { openError(r.error); $('go').disabled = $('cancel').disabled = false; return; }
    if (start) { hideReady(); Viz.showBall(true); keepFocus($('rail')); }
  }
  $('go').addEventListener('click', () => answer(true));
  $('cancel').addEventListener('click', () => answer(false));

  // Puts the last sort back (asks first). `fail` shows the error in the right place for the button used.
  async function undo(button, fail) {
    const yes = runMode === 'copy'
      ? await ask('Delete the copies?', `This deletes the ${counts.moved ? n(counts.moved) + ' ' : ''}copies this sort made. Your original files are not touched.`, 'Delete copies', true)
      : await ask('Put files back?', counts.moved ? `All ${n(counts.moved)} files go back to where they were.` : 'The files from the last sort go back to where they were.', 'Put files back');
    if (!yes) return;
    button.disabled = true;
    const r = await post('/api/undo', { speed: radio('speed') });
    button.disabled = false;
    if (!r.ok) { fail(r.error); return; }
    Viz.setOpenable(false);
    hideFinale();
    enterRunning();
  }
  $('undo').addEventListener('click', () => undo($('undo'), openError));
  $('undo-last').addEventListener('click', () => undo($('undo-last'), setupError));

  // Shows "The last sort can still be undone" on the start form when the server says it can.
  function showLastRun(can, mode) {
    $('last-run').hidden = !can;
    if (mode) setRunMode(mode);
    $('undo-last').textContent = runMode === 'copy' ? 'Remove the copies' : 'Put files back';
  }

  // Opens a sorted folder in Explorer; `key` names the folder card that was clicked.
  async function openFolder(key) {
    openError('');
    const r = await post('/api/open', { key });
    if (!r.ok) openError(r.error);
  }
  // Shows an error under the ending's buttons, or hides it when msg is empty.
  function openError(msg) {
    $('open-error').textContent = msg || '';
    $('open-error').hidden = !msg;
  }
  $('open-dest').addEventListener('click', () => openFolder(''));
  Viz.onOpen(openFolder);
  // The server renames the folder and sends new cards to every open window.
  Viz.onRename(async (key, name) => {
    openError('');
    const r = await post('/api/rename', { key, name });
    if (r.ok) announce(`Renamed to ${name}.`);
    else openError(r.error);
  });
  Viz.onFolders(f => {
    setCounts({ folders: f });
    if (finished) $('finale-sub').textContent = sortedLine(finished);
  });

  // ---------- Phase steps + numbers ----------
  const PHASES = ['scan', 'hash', 'similar', 'ready', 'move', 'clean', 'done'];
  // Moves the stepper on: earlier steps get a tick (and "completed" for screen readers), this one
  // is marked as current. Each step's name is also its tooltip, as narrow windows show only the current one.
  function setPhase(name) {
    const i = PHASES.indexOf(name === 'undo' ? 'move' : name);
    document.querySelectorAll('#rail li').forEach((li, j) => {
      li.classList.toggle('past', i >= 0 && j < i);
      li.classList.toggle('now', j === i);
      if (j === i) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      const label = li.dataset.phase === 'move' ? (name === 'undo' ? 'Undoing' : runMode === 'copy' ? 'Copying' : 'Sorting')
        : (li.dataset.label ||= li.textContent);
      li.textContent = label;
      li.title = label;
      if (i >= 0 && j < i) li.append(Object.assign(document.createElement('span'), { className: 'sr-only', textContent: ', completed' }));
      if (li.dataset.phase === 'clean') li.hidden = runMode === 'copy';
      if (li.dataset.phase === 'ready') li.hidden = runSpeed === 'fast'; // "As fast as possible" doesn't stop
      if (j === i && name !== 'done') announce(li.textContent);
    });
    const showBar = name === 'hash' || name === 'similar';
    $('progress').hidden = !showBar;
    if (showBar) $('progress').firstElementChild.style.width = '0%';
  }

  // Writes the latest numbers into the number strip.
  function setCounts(c) {
    counts = { ...counts, ...c };
    counts.percent = counts.found ? `${Math.floor((100 * (counts.moved || 0)) / counts.found)}` : '0'; // the "%" is its own unit
    for (const el of document.querySelectorAll('[data-count]')) {
      const v = counts[el.dataset.count];
      const text = typeof v === 'string' ? v : n(v);
      if (el.textContent !== text) el.textContent = text;
    }
    document.querySelector('.s-err').hidden = !counts.errors;
    document.querySelector('.s-skip').hidden = !counts.skipped;
  }

  // The ending's explanation: what was set aside, left where it was, or could not be sorted.
  function finaleText(c, mode) {
    const s = [];
    if (c.duplicates) s.push(`${plural(c.duplicates, 'duplicate was', 'duplicates were')} put in Duplicates folders.`);
    if (c.similar) s.push(`${plural(c.similar, 'look-alike photo was', 'look-alike photos were')} put in Look-alikes.`);
    if (c.skipped) s.push(`${plural(c.skipped, 'file of another kind (music, apps…) was', 'files of other kinds (music, apps…) were')} left where ${c.skipped === 1 ? 'it was' : 'they were'}.`);
    if (c.errors) s.push(`The list of changes says what went wrong with ${c.errors === 1 ? 'the problem file' : `the ${n(c.errors)} problem files`}, and how to fix it.`);
    if (mode === 'copy') s.push('Your original folders were not changed.');
    return s.join(' ');
  }

  // Shows the ending panel ("All sorted", "Undone", ...) with its title and text. tone picks its
  // icon: complete, warning (sorted with problems) or reverted. After an undo, starting again leads.
  function showFinale({ title, sub, text, sorted, tone }) {
    $('finale').dataset.tone = tone;
    $('new-run').classList.toggle('primary', !sorted);
    $('finale-title').textContent = title;
    $('finale-sub').textContent = sub;
    $('finale-text').textContent = text;
    $('finale-text').hidden = !text;
    $('open-dest').hidden = !sorted;
    $('open-hint').hidden = !sorted;
    openError('');
    showPanel($('finale'), $('finale-title'), `${title}. ${sub}`);
  }
  // Hides the ending and brings the sphere back.
  function hideFinale() { $('finale').hidden = true; finished = null; panelTurn++; Viz.showBall(true); }

  // The finished run while its ending shows (after a refresh the folder counts arrive a moment later).
  let finished = null;
  const sortedLine = c => `${plural(c.moved, 'file', 'files')} in ${plural(Viz.folders(), 'folder', 'folders')}`;

  // The ending after a sort or copy has finished.
  function finishSorted(c, mode) {
    finished = c;
    setState('done');
    Viz.setOpenable(true);
    $('undo').hidden = false;
    $('undo').disabled = false;
    $('report-link').href = '/api/report?t=' + Date.now();
    showFinale({
      // "All" only when it really was all.
      title: c.errors
        ? `${mode === 'copy' ? 'Copied' : 'Sorted'}, with ${plural(c.errors, 'problem', 'problems')}`
        : mode === 'copy' ? 'All copied' : 'All sorted',
      sub: sortedLine(c),
      text: finaleText(c, mode),
      sorted: true,
      tone: c.errors ? 'warning' : 'complete',
    });
  }

  // ---------- Find duplicates (read-only: the server only reads; this page only lists) ----------
  const dupFolders = [];
  let dupResult = null;
  // Each group's own decision, made after looking: { rule: oldest|newest|best|pick|all, pick: file }.
  const basis = new Map();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Switches the start form between "Sort a folder" and "Find duplicates".
  function setTask(task) {
    $('task-sort').hidden = task !== 'sort';
    $('task-dups').hidden = task !== 'dups';
    $('setup-title').textContent = task === 'sort' ? 'Sort a folder' : 'Find duplicates';
    setupError('');
    if (task === 'dups') showDupLast();
  }
  document.querySelectorAll('input[name=task]').forEach(r => r.addEventListener('change', () => setTask(radio('task'))));

  // Adds a folder to the duplicate check, once (Windows ignores upper/lower case in names).
  function addDupFolder(p) {
    if (!dupFolders.some(f => f.toLowerCase() === p.toLowerCase())) dupFolders.push(p);
    renderDupFolders();
  }
  // Redraws the list of folders to check, each with a Remove button.
  function renderDupFolders() {
    $('dup-folders').replaceChildren(...dupFolders.map((p, i) => {
      const li = el('li');
      const out = el('output', 'path', p);
      out.title = p;
      const rm = el('button', 'btn small tertiary', 'Remove');
      rm.type = 'button';
      rm.setAttribute('aria-label', `Remove ${p}`);
      rm.addEventListener('click', () => { dupFolders.splice(i, 1); renderDupFolders(); $('dup-add').focus(); });
      li.append(out, rm);
      return li;
    }));
    $('dup-start').disabled = !dupFolders.length;
    $('dup-add').textContent = dupFolders.length ? 'Add another folder…' : 'Add a folder…';
  }
  $('dup-add').addEventListener('click', () => openPicker('dups'));

  $('dup-start').addEventListener('click', () => beginCheck('/api/dups', { folders: dupFolders }));

  // A list saved earlier with "Save list": read here (nothing is uploaded anywhere), then its files
  // are checked again and the choices in it come back.
  let savedChoices = null;
  $('dup-open').addEventListener('click', () => $('dup-file').click());
  $('dup-file').addEventListener('change', async () => {
    const file = $('dup-file').files[0];
    $('dup-file').value = '';
    if (!file) return;
    const rows = parseCsv((await file.text()).replace(/^﻿/, ''));
    const col = name => rows[0]?.indexOf(name) ?? -1;
    const [cGroup, cBasis, cDecision, cFile, cFolder] = ['Group', 'Kept based on', 'Decision', 'File', 'Folder'].map(col);
    if ([cGroup, cFile, cFolder].includes(-1)) {
      setupError(`${file.name} isn't a list saved by File Organizer. Open the file made by "Save list".`);
      return;
    }
    const BASIS = { Oldest: 'oldest', Newest: 'newest', 'Best quality': 'best', 'Picked by hand': 'pick', 'Keep all': 'all' };
    // path (lower case) → saved group number; group number → { rule, keep }; the paths as written
    const byPath = new Map(), groups = new Map(), paths = [];
    for (const row of rows.slice(1)) {
      if (!row[cFile]) continue;
      const p = `${row[cFolder]}\\${row[cFile]}`;
      paths.push(p);
      byPath.set(p.toLowerCase(), row[cGroup]);
      const s = groups.get(row[cGroup]) || { rule: BASIS[row[cBasis]] || null, keep: null };
      if (row[cDecision] === 'Keep') s.keep = p.toLowerCase();
      groups.set(row[cGroup], s);
    }
    savedChoices = { byPath, groups };
    beginCheck('/api/dups/load', { paths });
  });

  // Starts a duplicate check (of folders, or of a saved list's files) and shows the progress screen.
  async function beginCheck(url, body) {
    setupError('');
    const r = await post(url, body)
      ;
    if (!r.ok) { setupError(r.error); savedChoices = null; return; }
    setState('dups');
    dupResult = null;
    basis.clear();
    allRule = null;
    $('dups').hidden = false;
    $('dups-progress').hidden = false;
    $('dups-list').replaceChildren();
    $('dups-save').disabled = true;
    $('dups-move').disabled = true;
    $('dups-error').hidden = true;
    dupsNote('');
    $('dups-title').textContent = 'Looking for duplicates';
    $('dups-title').focus();
    pollDups(++checkNo);
  }
  let checkNo = 0; // which check the page is following (the logo's "go to the start" ends it)

  // Rows of a CSV file (quoted cells may hold commas, quotes and line breaks).
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // The choices of a saved list, onto the groups found again. The rule most groups used becomes
  // the choice for every group; the others stay as those groups' own choices.
  function restoreChoices() {
    const { byPath, groups } = savedChoices;
    savedChoices = null;
    const P = i => dupResult.files[i].path.toLowerCase();
    const found = dupResult.groups.map(g => {
      const s = groups.get(g.files.map(i => byPath.get(P(i))).find(no => no != null));
      if (!s?.rule || (s.rule === 'all' && g.kind !== 'ask')) return null;
      if (s.rule !== 'pick') return { rule: s.rule };
      const i = g.files.find(i => P(i) === s.keep);
      return i == null ? null : { rule: 'pick', pick: i };
    });
    const used = {};
    for (const b of found) if (b && RULES[b.rule]) used[b.rule] = (used[b.rule] || 0) + 1;
    allRule = Object.keys(used).sort((a, b) => used[b] - used[a])[0] || null;
    found.forEach((b, gi) => { if (b && b.rule !== allRule) basis.set(gi, b); });
  }

  // Asks the server how the duplicate check is going, every 0.4 s, until it has finished.
  async function pollDups(no) {
    const s = await (await fetch('/api/dups')).json();
    if (no !== checkNo) return; // the user went to the start meanwhile
    if (s.running) {
      showProgress(s);
      setTimeout(() => pollDups(no), 400);
    } else if (s.error) {
      $('dups-progress').hidden = true;
      $('dups-title').textContent = 'The check stopped';
      $('dups-sub').textContent = '';
      $('dups-error').textContent = s.error;
      $('dups-error').hidden = false;
    } else {
      dupResult = s.result;
      if (savedChoices) restoreChoices();
      $('dups-undo').hidden = !s.canUndoAside;
      showDups();
    }
  }

  // While checking: the step and why, the file being read, what was found, the last files.
  function showProgress(s) {
    const fileName = p => p.slice(p.lastIndexOf('\\') + 1);
    $('dp-step').textContent = s.step;
    $('dp-about').textContent = s.about;
    $('dp-fill').style.width = s.total ? `${(100 * s.done) / s.total}%` : '0';
    $('dp-count').textContent = s.total ? `${n(s.done)} of ${n(s.total)}` : `${n(s.done)} files so far`;
    $('dp-current').textContent = s.current || '…';
    $('dp-current').title = s.current;
    const f = s.found;
    $('dp-found').textContent = `${plural(f.photo + f.video + f.document, 'file', 'files')}: ${plural(f.photo, 'photo', 'photos')}, ` +
      `${plural(f.video, 'video', 'videos')}, ${plural(f.document, 'document', 'documents')}` +
      (!['Finding files', 'Opening the saved list', 'Comparing files'].includes(s.step) ?`. ${plural(s.identical, 'identical copy', 'identical copies')} so far.` : '.');
    $('dp-recent').replaceChildren(...s.recent.slice(1).filter(Boolean).map(p => { const li = el('li', null, p); li.title = fileName(p); return li; }));
    $('dups-sub').textContent = `${s.step}${s.total ? `: ${n(s.done)} of ${n(s.total)}` : ''}…`;
  }

  const exifIso = t => t.replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3');
  const takenOf = f => Date.parse(exifIso(f.taken));
  // To the second: copies are often made within the same minute, and Oldest/Newest go by these times.
  const when = ms => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
  const size = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const folderOf = p => p.slice(0, p.lastIndexOf('\\'));
  // Oldest/newest go by when each file was created on this PC: copies of one photo share the date
  // taken, but a copy is created when it is made.
  const born = f => f.created || f.modified;
  // A name Windows or a phone gives a copy: "x - Copy.jpg", "x - Copy (2).jpg", "x (1).jpg", "Copy of x.jpg".
  const copyName = f => / - copy( \(\d+\))?(\.\w+)?$| copy( \d+)?(\.\w+)?$| \(\d{1,2}\)(\.\w+)?$|^copy of /i.test(f.name);
  const RULES = {
    oldest: (a, b) => born(a) - born(b),
    newest: (a, b) => born(b) - born(a),
    best: (a, b) => (b.w * b.h || 0) - (a.w * a.h || 0) || b.size - a.size, // most pixels, then biggest file
  };
  // One choice for every group (Oldest/Newest/Best quality), set above the list; null until chosen.
  let allRule = null;
  const ruleOf = gi => basis.get(gi) || (allRule ? { rule: allRule } : null);
  // The copy kept in group `gi`: a file index, 'all', or null (not decided yet). On a tie, the copy
  // with the original name (not "… - Copy") wins, then the path in A–Z order.
  function keeperOf(g, gi) {
    const b = ruleOf(gi);
    if (!b) return null;
    if (b.rule === 'all') return 'all';
    if (b.rule === 'pick') return b.pick ?? null;
    const F = i => dupResult.files[i];
    return [...g.files].sort((x, y) => RULES[b.rule](F(x), F(y)) || copyName(F(x)) - copyName(F(y)) ||
      F(x).path.localeCompare(F(y).path))[0];
  }

  // Everything known about a file, in the order shown. Rows no copy has are left out.
  const exposure = v => (v >= 1 ? `${+v.toFixed(1)} s` : `1/${Math.round(1 / v)} s`);
  const PROPS = [
    ['Moved to', f => (f.movedTo ? folderOf(f.movedTo) : null)],
    ['Name', f => f.name],
    ['Folder', f => folderOf(f.path)],
    ['Type', f => (f.name.includes('.') ? f.name.split('.').pop().toUpperCase() : '')],
    ['File size', f => `${size(f.size)} (${n(f.size)} bytes)`],
    ['Created', f => (f.created ? when(f.created) : null)],
    ['Last changed', f => when(f.modified)],
    ['Date taken', f => (f.taken ? when(takenOf(f)) : f.kind === 'photo' ? 'Not saved' : null)],
    ['Digitized', f => (f.props?.digitized ? when(Date.parse(exifIso(f.props.digitized))) : null)],
    ['Pixels', f => (f.w ? `${f.w} × ${f.h} (${((f.w * f.h) / 1e6).toFixed(1)} MP)` : null)],
    ['Format', f => f.props?.format?.toUpperCase()],
    ['Colour', f => (f.props?.space ? `${f.props.space}${f.props.depth ? `, ${f.props.depth}` : ''}${f.props.alpha ? ', with transparency' : ''}` : null)],
    ['Resolution', f => (f.props?.density ? `${f.props.density} DPI` : null)],
    ['Orientation', f => (f.props?.orientation > 1 ? `Turned (EXIF ${f.props.orientation})` : null)],
    ['Camera', f => f.camera],
    ['Lens', f => f.props?.lens],
    ['Exposure', f => (f.props?.exposure ? exposure(f.props.exposure) : null)],
    ['Aperture', f => (f.props?.fnumber ? `f/${+f.props.fnumber.toFixed(1)}` : null)],
    ['ISO', f => f.props?.iso],
    ['Focal length', f => (f.props?.focal ? `${+f.props.focal.toFixed(1)} mm` : null)],
    ['Location', f => f.place],
    ['Software', f => f.props?.software],
    ['Artist', f => f.props?.artist],
    ['Copyright', f => f.props?.copyright],
    ['Fingerprint', f => (f.sha ? `${f.sha.slice(0, 16)}…` : null)],
  ];

  // Opens a picture at full size in the viewer.
  function view(i) {
    const f = dupResult.files[i];
    $('viewer-title').textContent = `${f.name}: ${folderOf(f.path)}`;
    $('viewer-img').src = `/api/dupimage/${i}?size=1800&v=${dupResult.id}`;
    $('viewer-img').alt = f.name;
    $('viewer').showModal();
  }
  $('viewer').addEventListener('click', e => { if (e.target === $('viewer')) $('viewer').close(); }); // click outside closes

  // One group: every copy with a large preview and all its properties (values that differ between
  // the copies in red), then this group's own "Keep based on" choice.
  function renderGroup(g, gi) {
    const li = el('li', `group ${g.kind}`);
    const files = g.files.map(i => dupResult.files[i]);
    const b = ruleOf(gi) || {};
    const own = allRule && basis.has(gi); // this group differs from the choice for every group
    const keep = keeperOf(g, gi);
    const head = el('h3');
    const why = g.kind === 'exact' ? `Identical files: ${files.length} copies, every byte the same`
      : g.kind === 'same' ? `Same picture and same details, saved differently: ${files.length} copies`
        : `Your call: the same picture, but the ${g.differs.join(' and ')} ${g.differs.length > 1 ? 'differ' : 'differs'}`;
    head.append(el('span', null, files[0].name), el('span', 'why', why));

    const rows = PROPS.map(([label, get]) => [label, files.map(f => get(f) ?? null)]).filter(([, vals]) => vals.some(v => v != null && v !== ''));
    const copies = el('div', 'copies');
    g.files.forEach((i, k) => {
      const f = files[k];
      const verdict = f.deleted ? 'In Recycle Bin' : f.movedTo ? 'Moved aside' :keep === 'all' || keep === i ? 'Keep' : keep == null ? '' : 'Extra copy';
      const card = el('article', `copy${verdict === 'Keep' ? ' keep' : ''}`);
      const preview = el('button', 'preview');
      preview.type = 'button';
      if (f.thumb) {
        const img = el('img');
        Object.assign(img, { src: `/api/dupimage/${i}?size=600&v=${dupResult.id}`, alt: `Preview of ${f.name}`, loading: 'lazy' });
        preview.append(img);
        preview.setAttribute('aria-label', `See ${f.name} from ${folderOf(f.path)} full size`);
        preview.addEventListener('click', () => view(i));
      } else {
        preview.disabled = true; // videos and documents: no preview
        preview.append(Viz.icon(f.kind));
      }
      const dl = el('dl', 'props');
      for (const [label, vals] of rows) {
        const differs = new Set(vals.map(String)).size > 1;
        const dd = el('dd', differs ? 'diff' : null, vals[k] ?? '—');
        if (differs) dd.append(el('span', 'sr-only', ', differs')); // the red and the icon say it on screen
        dl.append(el('dt', differs ? 'diff' : null, label), dd);
      }
      const actions = el('div', 'actions');
      const reveal = el('button', 'btn small', 'Show in folder');
      reveal.type = 'button';
      reveal.addEventListener('click', async () => {
        const r = await post('/api/reveal', { i });
        if (!r.ok) dupsError(r.error);
      });
      if (!f.deleted) actions.append(reveal); // a copy in the Recycle Bin has no folder to show
      if (b.rule === 'pick') {
        const pick = el('button', `btn small${keep === i ? ' primary' : ''}`, keep === i ? 'Keeping this one' : 'Keep this one');
        pick.type = 'button';
        pick.setAttribute('aria-pressed', keep === i);
        pick.addEventListener('click', () => { basis.set(gi, { rule: 'pick', pick: i }); redraw(); });
        actions.append(pick);
      }
      // Cards/Comparison: preview, then the name with its badge (a dot and Keep / Extra copy).
      const head = el('div', 'copy-head');
      head.append(Object.assign(el('h4', null, f.name), { title: f.name }), el('span', `badge${verdict === 'Keep' ? '' : ' extra'}`, verdict));
      card.append(preview, head, dl, actions);
      copies.append(card);
    });

    // Chosen per group, only after looking.
    const decide = el('div', 'decide');
    const choices = el('div', 'segmented');
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-label', `Keep which copy of ${files[0].name}`);
    const options = [['oldest', 'Oldest'], ['newest', 'Newest'], ['best', 'Best quality'], ['pick', "I'll pick"]];
    if (g.kind === 'ask') options.push(['all', 'Keep all']);
    for (const [value, label] of options) {
      const opt = el('label');
      const r = el('input');
      Object.assign(r, { type: 'radio', name: `basis-${gi}`, value, checked: b.rule === value });
      r.addEventListener('change', () => {
        if (value === allRule) basis.delete(gi); // same as every group: follow it again
        else basis.set(gi, { rule: value, pick: b.pick });
        redraw();
      });
      opt.append(r, el('span', null, label));
      choices.append(opt);
    }
    const kept = typeof keep === 'number' ? dupResult.files[keep] : null;
    const status = keep === 'all' ? 'Keeping all: they are different photos.'
      : kept ? `Keeping the copy in ${folderOf(kept.path)}; ${plural(files.length - 1, 'other is an extra copy', 'others are extra copies')}.`
        : b.rule === 'pick' ? 'Press "Keep this one" on the copy to keep.' : 'Not decided yet.';
    decide.append(el('span', 'level-name', 'Keep based on'), choices, el('span', 'verdict', status));
    if (own) {
      const follow = el('button', 'btn small tertiary', 'Use the choice for every group');
      follow.type = 'button';
      follow.addEventListener('click', () => { basis.delete(gi); redraw(); });
      decide.append(el('span', 'verdict own', 'Chosen for this group only.'), follow);
    }
    li.append(head, copies, decide);

    // Redraw just this group, keeping the keyboard where it was.
    function redraw() {
      const fresh = renderGroup(g, gi);
      li.replaceWith(fresh);
      updateMove();
      const focusable = fresh.querySelector('input:checked, .btn.primary') || fresh;
      focusable.focus();
    }
    return li;
  }

  // Shows the results: title, summary, the "Keep in every group" bar and every group.
  function showDups() {
    const r = dupResult;
    const extras = r.groups.reduce((t, g) => t + g.files.length - 1, 0);
    const asks = r.groups.filter(g => g.kind === 'ask').length;
    $('dups-progress').hidden = true;
    $('dups-title').textContent = r.groups.length ? `${plural(r.groups.length, 'file has', 'files have')} copies` : 'No duplicates found';
    $('dups-sub').textContent = (r.fromList
      ? `${n(r.checked)} files from the saved list checked again` +
        (r.missing ? ` (${plural(r.missing, 'file is', 'files are')} no longer where ${r.missing === 1 ? 'it was' : 'they were'})` : '') + '. '
      : `${n(r.checked)} files checked in ${plural(r.roots.length, 'folder', 'folders')}. `) + (r.groups.length
      ? `${plural(extras, 'extra copy', 'extra copies')}${asks ? `; ${plural(asks, 'group needs', 'groups need')} a closer look` : ''}. ` +
        'Choose what to keep for every group at once, or in each group after looking. Nothing is moved or deleted.'
      : 'No photo, video or document appears twice.');
    $('dups-save').disabled = !r.groups.length;
    $('dups-all').hidden = !r.groups.length;
    renderGroups();
    announce(`${$('dups-title').textContent}. ${$('dups-sub').textContent}`);
  }
  // Redraws every group, e.g. after the choice for every group changes (each group's own choice stays).
  function renderGroups() {
    document.querySelectorAll('input[name=all-basis]').forEach(r => { r.checked = r.value === allRule; });
    const own = allRule ? dupResult.groups.filter((g, gi) => basis.has(gi)).length : 0;
    $('all-note').textContent = !allRule ? 'Or choose in each group below.'
      : own ? `${plural(own, 'group keeps its own choice', 'groups keep their own choice')}.` :'You can still choose differently in any group.';
    $('dups-list').replaceChildren(...dupResult.groups.map(renderGroup));
    updateMove();
  }
  // Choosing for every group keeps the groups that were chosen differently; the rest follow it.
  document.querySelectorAll('input[name=all-basis]').forEach(r => r.addEventListener('change', () => {
    if (!dupResult) return; // no list yet
    allRule = r.value;
    dupResult.groups.forEach((g, gi) => { if (basis.get(gi)?.rule === allRule) basis.delete(gi); });
    renderGroups();
    announce(`Keeping the ${r.nextElementSibling.textContent.toLowerCase()} copy in every group without its own choice.`);
  }));

  // Shows an error on the duplicates screen, or hides it when msg is empty.
  function dupsError(msg) { $('dups-error').textContent = msg; $('dups-error').hidden = !msg; }
  // Shows a status note on the duplicates screen and reads it out to screen readers.
  function dupsNote(msg) { $('dups-note').textContent = msg; $('dups-note').hidden = !msg; if (msg) announce(msg); }

  // ---------- Moving extra copies aside (moved, never deleted; Undo puts them back) ----------
  // The copies marked "Extra copy" in decided groups and not moved yet.
  function extrasNow() {
    const out = [];
    dupResult.groups.forEach((g, gi) => {
      const keep = keeperOf(g, gi);
      if (typeof keep === 'number') for (const i of g.files) if (i !== keep && !gone(dupResult.files[i])) out.push(i);
    });
    return out;
  }
  const gone = f => f.movedTo || f.deleted;
  // Puts the number of extra copies on the Move and Delete buttons (and disables them at 0).
  function updateMove() {
    const k = dupResult ? extrasNow().length : 0;
    $('dups-move').disabled = $('dups-delete').disabled = !k;
    $('dups-move').textContent = k ? `Move ${plural(k, 'extra copy', 'extra copies')} aside…` : 'Move extra copies aside…';
    $('dups-delete').textContent = k ? `Delete ${plural(k, 'extra copy', 'extra copies')}…` : 'Delete extra copies…';
  }

  // Deleting sends the extra copies to the Recycle Bin (restore them from there); never for good.
  $('dups-delete').addEventListener('click', async () => {
    const picks = extrasNow();
    const bytes = picks.reduce((t, i) => t + dupResult.files[i].size, 0);
    if (!(await ask(`Delete ${plural(picks.length, 'extra copy', 'extra copies')} (${size(bytes)})?`,
      'They go to the Recycle Bin, where you can restore them. The copy you keep in each group stays where it is. ' +
      'Copies on a USB stick or network drive have no Recycle Bin, so those are left (move them aside instead).', 'Delete copies', true))) return;
    dupsError('');
    $('dups-delete').disabled = $('dups-move').disabled = true;
    const r = await post('/api/dups/delete', { files: picks })
      ;
    if (!r.ok) { dupsError(r.error); updateMove(); return; }
    for (const i of r.deleted) dupResult.files[i].deleted = true;
    showDups();
    dupsNote(`${plural(r.deleted.length, 'extra copy is', 'extra copies are')} in the Recycle Bin.`);
    if (r.errors.length) dupsError(r.errors.join(' '));
  });
  $('dups-move').addEventListener('click', () => openPicker('aside'));

  // Moves the extra copies into the chosen folder (asks first) and marks them "Moved aside".
  async function moveExtras(aside) {
    const picks = extrasNow();
    const bytes = picks.reduce((t, i) => t + dupResult.files[i].size, 0);
    if (!(await ask(`Move ${plural(picks.length, 'extra copy', 'extra copies')} (${size(bytes)}) aside?`,
      `Into ${aside}\n\nThey are moved, not deleted. "Put moved copies back" returns every one to where it was.`, 'Move copies'))) return;
    dupsError('');
    $('dups-move').disabled = true;
    const r = await post('/api/dups/move', { aside, files: picks })
      ;
    if (!r.ok) { dupsError(r.error); updateMove(); return; }
    for (const m of r.moved) dupResult.files[m.i].movedTo = m.to;
    showDups();
    dupsNote(`Moved ${plural(r.moved.length, 'extra copy', 'extra copies')} into ${r.aside}.`);
    if (r.errors.length) dupsError(`${plural(r.errors.length, 'copy', 'copies')} couldn't be moved: ${r.errors.join(' ')}`);
    $('dups-undo').hidden = false;
  }

  // Asks, then puts the moved-aside copies back. Returns the server's reply, or null if the user said no.
  async function putBack(button) {
    if (!(await ask('Put moved copies back?', 'Every extra copy that was moved aside goes back to where it was.', 'Put copies back'))) return null;
    button.disabled = true;
    const r = await post('/api/dups/undo', {});
    button.disabled = false;
    return r;
  }
  $('dups-undo').addEventListener('click', async () => {
    const r = await putBack($('dups-undo'));
    if (!r) return;
    if (!r.ok) { dupsError(r.error); return; }
    const s = await (await fetch('/api/dups')).json(); // the server knows which copies are back
    if (s.result) dupResult = s.result;
    showDups();
    $('dups-undo').hidden = !s.canUndoAside;
    dupsNote(`${plural(r.restored, 'copy is', 'copies are')} back where ${r.restored === 1 ? 'it was' : 'they were'}.` +
      (r.failed ? ` ${plural(r.failed, 'copy', 'copies')} couldn't be put back yet: ${r.errors.join(' ')}` : ''));
  });
  // On the start form, after a restart: the last move aside can still be undone.
  async function showDupLast() {
    try { $('dup-last').hidden = !(await (await fetch('/api/dups?brief=1')).json()).canUndoAside; } catch { /* server stopped */ }
  }
  $('dup-undo-last').addEventListener('click', async () => {
    const r = await putBack($('dup-undo-last'));
    if (!r) return;
    if (!r.ok) { setupError(r.error); return; }
    announce(`${plural(r.restored, 'copy is', 'copies are')} back where ${r.restored === 1 ? 'it was' : 'they were'}.`);
    if (r.failed) setupError(`${plural(r.failed, 'copy', 'copies')} couldn't be put back yet: ${r.errors.join(' ')}`);
    showDupLast();
  });

  // The decisions as a spreadsheet file (opens in Excel), made in the page: no upload anywhere.
  $('dups-save').addEventListener('click', () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const MATCH = { exact: 'Identical files', same: 'Same picture, same details', ask: 'Same picture, different details' };
    const BASIS = { oldest: 'Oldest', newest: 'Newest', best: 'Best quality', pick: 'Picked by hand', all: 'Keep all' };
    const COLS = PROPS.filter(([label]) => label !== 'Name'); // the name is the File column
    const rows = [['Group', 'Match', 'Kept based on', 'Decision', 'File', ...COLS.map(([label]) => label)]];
    dupResult.groups.forEach((g, gi) => {
      const keep = keeperOf(g, gi);
      const b = ruleOf(gi);
      for (const i of g.files) {
        const f = dupResult.files[i];
        const decision = f.deleted ? 'Deleted (Recycle Bin)' : keep === 'all' ? 'Keep (different photos)' : keep == null ? 'Not decided' : keep === i ? 'Keep' : 'Extra copy';
        rows.push([gi + 1, MATCH[g.kind], b ? BASIS[b.rule] : '', decision, f.name, ...COLS.map(([, get]) => get(f) ?? '')]);
      }
    });
    const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'duplicates.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('dups-back').addEventListener('click', leaveDups);
  // From the duplicates screen back to the start form.
  function leaveDups() {
    checkNo++;
    $('dups').hidden = true;
    setState('idle');
    showDupLast();
    $('setup-title').focus();
  }

  // ---------- The logo: back to the start form ----------
  // While something runs, the user is asked first; yes stops it on the server (a sort or Undo after
  // the file in hand, so files already moved stay in the undo log). Until the server confirms the
  // stop, the page ignores that run's events, so the start form doesn't jump back to the live view.
  let quitting = false;
  // What is running now, as the question to ask before stopping it, or null when nothing is.
  async function quitQuestion() {
    const [s, d] = await Promise.all([fetch('/api/status').then(r => r.json()), fetch('/api/dups?brief=1').then(r => r.json())]);
    if (d.running) return ['Stop the duplicate check?', 'Nothing has been moved or deleted. You can check again any time.', 'Stop checking'];
    const copy = runMode === 'copy';
    if (s.state === 'undoing') {
      return copy
        ? ['Stop removing the copies?', 'The copies removed so far stay removed. Press "Remove the copies" on the start page to remove the rest.', 'Stop removing']
        : ['Stop putting files back?', 'The files put back so far stay where they are now. Press "Put files back" on the start page to finish.', 'Stop putting back'];
    }
    if (s.state === 'ready') return ['Stop this sort?', `Nothing has been ${copy ? 'copied' : 'moved'} yet, so nothing changes.`, 'Stop sorting'];
    // The sort goes on while the question is open, so the text holds whether or not files have moved yet.
    if (s.state === 'running') {
      return copy
        ? ['Stop copying?', 'Files already copied stay in the sorted folder. "Remove the copies" on the start page deletes them.', 'Stop copying']
        : ['Stop sorting?', 'Files already moved stay in their new folders. "Put files back" on the start page returns them.', 'Stop sorting'];
    }
    return null;
  }
  $('home').addEventListener('click', async () => {
    const screen = document.body.dataset.state;
    if (screen === 'idle') { $('setup-title').focus(); return; }
    let q = null;
    try { q = await quitQuestion(); } catch { /* server stopped: just go to the start */ }
    if (q) {
      if (!(await ask(q[0], q[1], q[2], false, 'Keep going'))) return;
      const r = await post('/api/stop', {}).catch(() => ({ ok: false }));
      quitting = r.ok && screen !== 'dups'; // a duplicate check sends no events to ignore
    }
    if (screen === 'dups') leaveDups();
    else leaveRunning();
  });

  renderDupFolders();

  // ---------- Live events ----------
  const es = new EventSource('/api/events');
  // The browser fires its own data-less "error" when the connection drops (it then reconnects).
  const ENDS = ['stopped', 'cancelled', 'done', 'undo-done'];
  const on = (name, fn) => es.addEventListener(name, ev => {
    if (!ev.data) return;
    if (quitting) {
      if (!ENDS.includes(name)) return;
      // The run has ended: the start form's "undo the last sort" line may now apply.
      quitting = false;
      fetch('/api/status').then(r => r.json()).then(s => showLastRun(s.canUndo, s.undoMode)).catch(() => {});
      return;
    }
    fn(JSON.parse(ev.data));
  });

  on('mode', e => setRunMode(e.mode));
  on('phase', e => {
    if (e.phase !== 'done') enterRunning();
    setPhase(e.phase);
    if (e.phase === 'ready') showReady(counts);
    else if (!$('ready').hidden) { hideReady(); Viz.showBall(true); } // started from another window
  });
  on('cancelled', () => leaveRunning());
  on('stopped', () => leaveRunning()); // stopped from another window
  on('files-found', e => {
    setCounts({ found: e.total, ...e.byType });
    Viz.found(e.byType);
  });
  on('progress', e => {
    const pct = e.total ? Math.round((100 * e.done) / e.total) : 100;
    $('progress').firstElementChild.style.width = pct + '%';
    $('progress').setAttribute('aria-valuenow', pct);
  });
  on('plan', e => { planned = e; Viz.plan(e.cards, e.photos); });
  on('move', e => Viz.move(e));
  on('counts', e => setCounts(e));
  on('filled', e => Viz.setFilled(e));
  on('error', e => {
    console.warn('[File Organizer]', e.message);
    document.querySelector('.s-err').title = e.message;
  });
  on('done', async e => {
    setRunMode(e.mode);
    setCounts(e.counts);
    await Viz.settled();
    finishSorted(e.counts, e.mode);
  });
  on('undo-done', async e => {
    await Viz.settled();
    const failed = e.failed || 0;
    setState('done');
    $('undo').hidden = !failed;
    $('undo').disabled = false;
    const what = runMode === 'copy' ? 'copies were removed' : 'files are back where they were';
    showFinale({
      title: failed ? 'Partly undone' : 'Undone',
      sub: `${n(e.restored)} ${what}.`,
      text: failed ? `${n(failed)} could not be handled yet, usually because the file is open in another program. Close it and press the button again.` : '',
      sorted: false,
      tone: failed ? 'warning' : 'reverted',
    });
  });

  // Rebuild after a refresh mid-run or after a finished run.
  setState('idle');
  fetch('/api/status').then(r => r.json()).then(async s => {
    if (s.undoMode) setRunMode(s.undoMode);
    if (s.state === 'ready') { enterRunning(); setCounts(s.counts); setPhase('ready'); showReady(s.counts); }
    else if (s.state === 'running' || s.state === 'undoing') enterRunning();
    else if (s.state === 'done') {
      enterRunning();
      setCounts(s.counts);
      setPhase('done');
      finishSorted(s.counts, runMode);
    } else showLastRun(s.canUndo, s.undoMode);
  }).catch(() => {});
})();
