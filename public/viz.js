// Stage. Centre: a turning sphere of everything still to sort, one shape per file (up to
// MAX_ITEMS), which thins out as files fly out; a caption under it gives the exact count.
// Sides: one card per real destination folder, filling up as files land, with the latest arrivals.
// Files are shapes everywhere: photos rose rounded tiles, videos violet capsules, documents ochre
// folded pages (colours from styles.css). Once the plan is made, a photo with a thumbnail shows
// that picture instead, on the sphere and in flight.
// The ball and the flights are drawn on one fixed, full-window canvas (#fx); the cards are HTML.
(function () {
  const canvas = document.getElementById('fx');
  const ctx = canvas.getContext('2d');
  const ballEl = document.getElementById('ball');
  const colL = document.getElementById('cards-left');
  const colR = document.getElementById('cards-right');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const MAX_ITEMS = 6000;     // one shape per file up to here; beyond, each shape stands for several
  const TILT = 0.42;          // the sphere leans towards the viewer, so its top is seen
  const SPIN = 0.00018;       // radians per ms: one turn in about 35 s
  const MAX_FLIGHTS = 240;
  const FLIGHT_MS = 850;
  const CHIP = 18;
  const RECENT = 8;
  const TILE = 40, TILE_GAP = 8; // a card's thumbnail tiles: 40px squares, 8px apart
  const DENSE_AT = 20;
  const THUMB_MS = 200;
  const KINDS = ['photo', 'video', 'document'];
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const FONT = getComputedStyle(document.documentElement).getPropertyValue('--font-family').trim() || 'sans-serif';

  let W = 0, H = 0, dpr = 1;
  const colors = {};
  let running = false;
  let ballShown = true;
  let ballAlpha = 1; // eases towards 1 or 0, so the sphere fades rather than blinks
  let ballGone = []; // waiting for the sphere to finish fading out

  // Sphere: items spread evenly over its surface (a Fibonacci sphere). Each kind leaves in a
  // scattered order, so the sphere thins out evenly instead of emptying from one side.
  let totals = { photo: 0, video: 0, document: 0 }; // files of each kind
  let moved = { photo: 0, video: 0, document: 0 };  // of those, sorted so far (landed or in the air)
  let items = [];                                   // { kind, x, y, z } unit vectors
  let byKind = { photo: [], video: [], document: [] }; // leaving order (rank) → item index
  let perKind = { photo: 0, video: 0, document: 0 };   // items of each kind
  let frozen = false;
  let spin = 0, lastT = 0;
  // Photos on the sphere show their own thumbnails: the ids in moving order (from the plan), and
  // each loaded thumbnail pre-cut into a rounded tile once, so a frame only copies pixels.
  let photoIds = [];
  const tiles = new Map(); // photo id → rounded canvas, or null while loading / when none
  const tileQueue = [];
  let tileLoads = 0;
  const TILE_PX = 40, TILE_LOADS = 4; // 40px covers a 22px tile on a 1.75x screen

  // Cards
  const cards = new Map(); // key → { key, el, total, count, inflight, kind, recent, lastThumbs }
  const dirty = new Set();
  let flights = [];
  const thumbs = new Map(); // fileId → <img>, shared by its card and its flight
  let openable = false;
  let onOpen = () => {};
  let onRename = () => {};
  let onFolders = () => {};
  let settleWaiters = [];

  // ---------- helpers ----------
  const now = () => performance.now();
  const clamp01 = t => Math.max(0, Math.min(1, t));
  // Thrown, not slid: quick off the sphere, slowing into its slot.
  const ease = t => 1 - Math.pow(1 - t, 3);
  const fmt = v => (v || 0).toLocaleString();

  // A repeatable "random" number from 0 to 1 made from two whole numbers, so the sphere looks the same every frame.
  function rnd(a, b = 0) {
    let h = (a * 374761393 + b * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Reads the file-kind colours from the CSS, so the canvas matches the current light/dark theme.
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    for (const k of KINDS) colors[k] = cs.getPropertyValue('--' + k).trim();
    colors.ink = cs.getPropertyValue('--text-primary').trim();
    colors.muted = cs.getPropertyValue('--text-secondary').trim();
    makeIconTiles();
  }

  // A file without a thumbnail is drawn as its kind's line icon (the same icons as the cards), in
  // its kind's colour. Each icon is drawn once into a small canvas, again when the theme changes.
  const iconTiles = {};
  let iconGen = 0;
  // Draws each kind's icon tile; a newer call (theme changed meanwhile) wins.
  function makeIconTiles() {
    const gen = ++iconGen;
    for (const k of KINDS) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${TILE_PX}" height="${TILE_PX}" fill="none" stroke="${colors[k]}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
      const img = new Image();
      img.onload = () => {
        if (gen !== iconGen) return; // the theme changed again meanwhile
        const c = document.createElement('canvas');
        c.width = c.height = TILE_PX;
        c.getContext('2d').drawImage(img, 0, 0, TILE_PX, TILE_PX);
        iconTiles[k] = c;
      };
      img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
    }
  }

  // Draws one file at (x, y), size s: its thumbnail when there is one, otherwise its kind's icon.
  function drawFile(kind, tile, x, y, s) {
    const pic = tile || iconTiles[kind];
    if (pic) ctx.drawImage(pic, x - s / 2, y - s / 2, s, s);
  }

  // Makes an element with a class name and text.
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- ball ----------
  // Makes the shapes on the sphere: one per file (up to MAX_ITEMS), shared out by kind.
  function buildItems() {
    const sum = KINDS.reduce((n, k) => n + totals[k], 0);
    const N = Math.min(MAX_ITEMS, sum);
    // Share the items out by kind (largest remainder), then scatter the kinds over the spiral.
    const exact = KINDS.map(k => (sum ? (totals[k] * N) / sum : 0));
    const n = exact.map(Math.floor);
    let left = N - n.reduce((a, b) => a + b, 0);
    [...exact.keys()].sort((a, b) => (exact[b] - n[b]) - (exact[a] - n[a])).forEach(i => { if (left > 0) { n[i]++; left--; } });
    const kinds = [];
    KINDS.forEach((k, i) => { for (let j = 0; j < n[i]; j++) kinds.push(k); });
    const order = kinds.map((k, i) => ({ k, r: rnd(i, 17) })).sort((a, b) => a.r - b.r);
    items = order.map(({ k }, i) => {
      const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * GOLDEN;
      return { kind: k, x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    });
    byKind = { photo: [], video: [], document: [] };
    items.forEach((it, i) => byKind[it.kind].push(i));
    for (const k of KINDS) byKind[k].sort((a, b) => rnd(a, 29) - rnd(b, 29));
    KINDS.forEach((k, i) => { perKind[k] = n[i]; });
  }

  // How many shapes of one kind are still on the sphere (files not sorted yet).
  function visibleOf(k) {
    if (!totals[k]) return 0;
    return Math.round((perKind[k] * Math.max(0, totals[k] - moved[k])) / totals[k]);
  }

  const filesLeft = () => KINDS.reduce((n, k) => n + Math.max(0, totals[k] - moved[k]), 0);
  const filesPerShape = () => { const all = KINDS.reduce((n, k) => n + totals[k], 0); return items.length ? all / items.length : 1; };

  // Measured once per frame: every flight aiming at the ball shares it.
  let geom = null, geomFrame = -1, frameNo = 0;
  // Where the sphere is on screen and how big its shapes are (measured once per frame).
  function ballGeom() {
    if (geomFrame === frameNo && geom) return geom;
    geomFrame = frameNo;
    return (geom = measureBall());
  }

  // Radius leaves room for the caption. Shape size comes from the spacing of the full sphere,
  // so shapes keep their size while it thins out.
  function measureBall() {
    const r = ballEl.getBoundingClientRect();
    const R = Math.max(40, Math.min(r.width, r.height - 56) / 2 - 24);
    const N = Math.max(items.length, 1);
    const s = Math.min(22, 0.82 * R * Math.sqrt((4 * Math.PI) / N));
    return { cx: r.left + r.width / 2, cy: r.top + (r.height - 56) / 2 + 12, R, s, rect: r };
  }

  // Item i turned by the spin and tilted: screen position, depth (-1 back … 1 front).
  function itemPos(i, g) {
    const it = items[i];
    const ca = Math.cos(spin), sa = Math.sin(spin), ct = Math.cos(TILT), st = Math.sin(TILT);
    const x = it.x * ca + it.z * sa, z0 = -it.x * sa + it.z * ca;
    const y = it.y * ct - z0 * st, z = it.y * st + z0 * ct;
    return { x: g.cx + x * g.R, y: g.cy - y * g.R, z };
  }

  // Where a file of this kind leaves from (the next shape of its kind to go) or returns to.
  function ballPoint(kind) {
    const g = ballGeom();
    const v = visibleOf(kind);
    const idx = byKind[kind] && byKind[kind][Math.max(0, v - 1)];
    return idx == null ? { x: g.cx, y: g.cy } : itemPos(idx, g);
  }

  // The photo that sits at this rank on the sphere: photos leave from the highest rank down, in
  // the order they are moved (several photos per shape past MAX_ITEMS). -1 when it has no thumbnail.
  function photoAt(rank) {
    if (!photoIds.length || !perKind.photo) return -1;
    const n = Math.floor(((perKind.photo - 1 - rank) * photoIds.length) / perKind.photo);
    return photoIds[n] ?? -1;
  }

  // The rounded thumbnail of a photo, or null until it has loaded (then the tile shape is drawn).
  // Asks for it the first time, a few at a time, so the server keeps up with the sorting.
  function tileOf(id) {
    if (id < 0) return null;
    if (!tiles.has(id)) { tiles.set(id, null); tileQueue.push(id); loadTiles(); }
    return tiles.get(id);
  }

  // Loads queued thumbnails, at most TILE_LOADS at once, and cuts each into a rounded tile.
  function loadTiles() {
    while (tileLoads < TILE_LOADS && tileQueue.length) {
      const id = tileQueue.shift();
      const ids = photoIds;
      const img = new Image();
      tileLoads++;
      img.onload = img.onerror = () => {
        tileLoads--;
        if (img.naturalWidth && ids === photoIds) {
          const c = document.createElement('canvas');
          c.width = c.height = TILE_PX;
          const g = c.getContext('2d');
          g.beginPath();
          g.roundRect(0, 0, TILE_PX, TILE_PX, TILE_PX * 0.22);
          g.clip();
          g.drawImage(img, 0, 0, TILE_PX, TILE_PX);
          tiles.set(id, c);
        }
        loadTiles();
      };
      img.src = `/api/thumb/${id}`;
    }
  }

  // Back half faint and smaller, then the front half. Photos with a loaded thumbnail show that
  // picture; everything else shows its kind's icon.
  function drawBall() {
    if (!items.length) return;
    const g = ballGeom();
    if (g.rect.bottom < 0 || g.rect.top > H) return;
    const vis = { photo: visibleOf('photo'), video: visibleOf('video'), document: visibleOf('document') };
    for (const front of [false, true]) {
      ctx.globalAlpha = ballAlpha * (front ? 1 : 0.28);
      for (const k of KINDS) {
        for (let rank = 0; rank < vis[k]; rank++) {
          const p = itemPos(byKind[k][rank], g);
          if ((p.z >= 0) !== front) continue;
          const s = g.s * (0.72 + 0.28 * Math.abs(p.z)) * (front ? 1 : 0.8);
          const tile = k === 'photo' ? tileOf(photoAt(rank)) : null;
          drawFile(k, tile, p.x, p.y, s);
        }
      }
    }
    ctx.globalAlpha = ballAlpha;
    drawCaption(g);
    ctx.globalAlpha = 1;
  }

  // The exact number still to sort, and what a shape stands for when it isn't one file, laid out
  // as a Content/Stat (Style=Inline): the number in Heading/XL, its two-line caption to the right.
  function drawCaption(g) {
    const left = filesLeft();
    const per = filesPerShape();
    const num = fmt(left);
    const line1 = `${left === 1 ? 'file' : 'files'} to sort`;
    const line2 = per > 1.05 ? `Each one stands for about ${fmt(Math.round(per))} files` : 'One picture or icon for each file';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `500 36px ${FONT}`;
    const wNum = ctx.measureText(num).width;
    ctx.font = `400 14px ${FONT}`;
    const wCap = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
    const x = g.cx - (wNum + 16 + wCap) / 2;
    const y = g.cy + g.R + 36; // the stat's middle; measureBall leaves 68px under the sphere
    ctx.font = `500 36px ${FONT}`;
    ctx.fillStyle = colors.ink;
    ctx.fillText(num, x, y);
    ctx.font = `400 14px ${FONT}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(line1, x + wNum + 16, y - 11);
    ctx.fillText(line2, x + wNum + 16, y + 11);
  }

  // ---------- cards ----------
  // Picks the icon for a column heading: the one kind its cards share, duplicates, or a folder.
  function sectionKind(list) {
    const ks = new Set(list.map(c => c.kind));
    if ([...ks].every(k => k === 'dup' || k === 'similar')) return 'dup';
    return ks.size === 1 ? [...ks][0] : 'mixed';
  }

  // How many cards go in the left column: at a section boundary when that is nearly even,
  // otherwise half, splitting a big section (its second part says "continued").
  function leftCount(sections) {
    const total = sections.reduce((n, s) => n + s.cards.length, 0);
    let best = 0, bestDiff = Infinity, left = 0;
    for (const s of sections) {
      left += s.cards.length;
      const diff = Math.abs(total - 2 * left);
      if (diff < bestDiff) { bestDiff = diff; best = left; }
    }
    return bestDiff <= 2 ? best : Math.ceil(total / 2);
  }

  // Line icons from the design system (24×24, stroke 1.75, drawn with the current text colour; CSS
  // gives each kind its colour): Media/image, File/video, File/document, File/duplicate (two
  // stacked sheets), File/similar (two overlapping circles), and File/folder for folders that hold
  // several kinds (a year, a place).
  const ICONS = {
    photo: '<path d="M5.5 4.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z"/><circle cx="9" cy="10" r="1.5"/><path d="M20.5 16l-5-5-9 8.5"/>',
    video: '<path d="M16 13l5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5"/><path d="M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/>',
    document: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
    dup: '<path d="M15 12v6M12 15h6"/><path d="M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
    similar: '<circle cx="9" cy="9" r="7"/><circle cx="15" cy="15" r="7"/>',
    mixed: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
  };
  // Makes one line icon as an SVG element. An unknown kind gets the folder icon.
  function icon(kind) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', `ico ${ICONS[kind] ? kind : 'mixed'}`);
    svg.setAttribute('aria-hidden', 'true'); // decoration: the name next to it says the same
    svg.innerHTML = ICONS[kind] || ICONS.mixed;
    return svg;
  }

  // A card (Cards/Group): an "open" button stretched over the whole card, then the header (kind
  // icon in a tile; where the folder sits, its name and "n of N"), a thin progress bar, the newest
  // arrivals and, after sorting, Open and Rename. Rename sits above the open button (buttons can't
  // hold buttons). The parts that change are kept so updates never search the DOM.
  function buildCard(c) {
    const card = el('div', 'card');
    card.dataset.kind = c.kind;
    card.title = c.key;
    const open = el('button', 'card-open');
    open.type = 'button';
    open.disabled = !openable;
    open.addEventListener('click', () => onOpen(c.key));
    const head = el('span', 'head');
    const tile = el('span', 'tile');
    tile.append(icon(c.kind));
    const text = el('span', 'text');
    if (c.caption) text.append(el('span', 'cap', c.caption));
    const nameEl = el('span', 'name', c.name);
    const count = el('span', 'count', `0 of ${fmt(c.total)}`);
    text.append(nameEl, count);
    head.append(tile, text);
    const track = el('span', 'track');
    const fill = el('span', 'fill');
    track.append(fill);
    const thumbsEl = el('span', 'thumbs');
    const actions = el('span', 'actions');
    const openLook = el('span', 'btn small', 'Open'); // looks like the DS button; the card-wide button does the work
    openLook.setAttribute('aria-hidden', 'true');
    const rename = el('button', 'btn small tertiary card-rename', 'Rename');
    rename.type = 'button';
    rename.setAttribute('aria-label', `Rename ${c.name} in ${c.section}`); // eight "07 July"s need their year
    rename.addEventListener('click', () => editName(c, nameEl));
    actions.append(openLook, rename);
    card.append(open, head, track, thumbsEl, actions);
    card.classList.toggle('openable', openable);
    return { el: card, openEl: open, countEl: count, thumbsEl, fillEl: fill };
  }

  // How many thumbnail tiles fit in a card's row (at least one). Measured once and kept, as
  // reading the width during a sort makes the browser lay out the page again; resize() forgets it.
  function tilesFit(card) {
    card.fit ||= Math.floor((card.thumbsEl.clientWidth + TILE_GAP) / (TILE + TILE_GAP)); // 0 while hidden: measure again later
    return Math.max(1, card.fit);
  }

  // One thumbnail tile: the file's picture, or its kind's icon when it has none.
  function thumbTile(r) {
    const t = el('span', 'thumb');
    t.append(r.thumb ? thumb(r.id) : icon(r.kind));
    return t;
  }

  // The name turns into a text box: Enter or clicking away saves, Esc cancels.
  function editName(c, nameEl) {
    const input = el('input', 'name-edit');
    input.value = c.name;
    input.setAttribute('aria-label', `New name for ${c.name}`);
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    // Ends renaming: save = true keeps the new name (Enter, click away), false keeps the old one (Esc).
    const finish = save => {
      if (done) return;
      done = true;
      input.replaceWith(nameEl);
      const name = input.value.trim();
      if (save && name && name !== c.name) onRename(c.key, name);
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  // Updates one card on screen: count, progress bar, "Done", its screen-reader label and (now and then) thumbnails.
  function render(card, t) {
    const e = card.el;
    const share = clamp01(card.count / (card.total || 1));
    const full = card.total > 0 && card.count >= card.total;
    card.countEl.textContent = full ? `Done, ${fmt(card.total)} ${card.total === 1 ? 'file' : 'files'}` : `${fmt(card.count)} of ${fmt(card.total)}`;
    card.fillEl.style.width = `${(100 * share).toFixed(1)}%`;
    e.classList.toggle('full', full);
    const where = card.caption && !/unknown$/.test(card.caption) ? ` in ${card.caption}` : card.caption ? `, ${card.caption.toLowerCase()}` : '';
    card.openEl.setAttribute('aria-label', `${card.name}${where}: ${fmt(card.count)} of ${fmt(card.total)} files${openable ? '. Open folder' : ''}`);
    if (t - card.lastThumbs < THUMB_MS) return false;
    card.lastThumbs = t;
    // The newest arrivals that fit; when more files are here than tiles, the last tile says "+N".
    const fit = tilesFit(card);
    const shown = card.count <= fit ? card.recent : fit > 1 ? card.recent.slice(1 - fit) : [];
    const more = shown.length ? card.count - shown.length : 0; // rebuilt cards (refresh, rename) have no tiles yet: no lone "+N"
    card.thumbsEl.replaceChildren(...shown.map(thumbTile), ...(more > 0 ? [el('span', 'thumb more', `+${fmt(more)}`)] : []));
    return true;
  }

  // Redraws the cards that changed since the last frame.
  function flush(t) {
    for (const card of dirty) if (render(card, t)) dirty.delete(card);
  }

  // The thumbnail of a file, made once and shared by its card and its flight.
  function thumb(id) {
    let img = thumbs.get(id);
    if (!img) {
      img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.src = `/api/thumb/${id}`;
      thumbs.set(id, img);
    }
    return img;
  }

  // How many folders have at least one file (the "Folders made" number).
  function foldersMade() {
    let n = 0;
    for (const c of cards.values()) if (c.count > 0) n++;
    return n;
  }

  // A file arrived at its card: count it and add its thumbnail.
  function land(card, e) {
    const was = card.count;
    card.count++;
    card.recent.push({ id: e.fileId, kind: e.kind, thumb: !!e.hasThumb });
    if (card.recent.length > RECENT) thumbs.delete(card.recent.shift().id);
    dirty.add(card);
    if (!was) onFolders(foldersMade());
  }

  // The opposite of land, for a file flying back during Undo.
  function unland(card, e) {
    card.count = Math.max(0, card.count - 1);
    const i = card.recent.findIndex(r => r.id === e.fileId);
    if (i >= 0) card.recent.splice(i, 1);
    thumbs.delete(e.fileId);
    dirty.add(card);
    if (!card.count) onFolders(foldersMade());
  }

  // Where a file lands in a card: the next thumbnail slot, or the middle of a compact card.
  function slotPoint(card) {
    const box = card.thumbsEl;
    const shown = box.offsetParent !== null; // hidden on compact cards
    const r = (shown ? box : card.el).getBoundingClientRect();
    if (shown) {
      const i = Math.min(card.recent.length + card.inflight, tilesFit(card) - 1);
      return { x: r.left + TILE / 2 + i * (TILE + TILE_GAP), y: r.top + TILE / 2 };
    }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  // ---------- flights ----------
  // Draws the files that fly from the sphere to their cards, and drops the ones that have landed.
  function drawFlights(t) {
    const live = [];
    for (const f of flights) {
      const raw = (t - f.t0) / FLIGHT_MS;
      if (raw < 0) { live.push(f); continue; }
      const k = ease(clamp01(raw)), u = 1 - k;
      // Aim at where the target is now: the columns can scroll and the ball turns.
      const from = f.from;
      const to = f.reverse ? ballPoint(f.kind) : slotPoint(f.card);
      const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - Math.hypot(to.x - from.x, to.y - from.y) * 0.22 };
      const x = u * u * from.x + 2 * u * k * mid.x + k * k * to.x;
      const y = u * u * from.y + 2 * u * k * mid.y + k * k * to.y;
      const img = f.img;
      if (img && img.complete && img.naturalWidth) {
        // A rounded photo in a frame of its kind's colour.
        ctx.save();
        ctx.fillStyle = colors[f.kind];
        ctx.beginPath();
        ctx.roundRect(x - CHIP / 2 - 2, y - CHIP / 2 - 2, CHIP + 4, CHIP + 4, 7);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(x - CHIP / 2, y - CHIP / 2, CHIP, CHIP, 5);
        ctx.clip();
        ctx.drawImage(img, x - CHIP / 2, y - CHIP / 2, CHIP, CHIP);
        ctx.restore();
      } else drawFile(f.kind, null, x, y, CHIP);
      if (raw >= 1) {
        if (!f.reverse) { f.card.inflight--; land(f.card, f.e); }
      } else live.push(f);
    }
    flights = live;
    if (!flights.length && settleWaiters.length) {
      const w = settleWaiters; settleWaiters = [];
      w.forEach(fn => fn());
    }
  }

  // ---------- frame ----------
  // Sizes the canvas to the window (sharp on high-DPI screens).
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const c of cards.values()) c.fit = 0; // card widths may have changed
  }

  // One animation frame: turn the sphere, move the flying files, redraw the cards that changed.
  function frame() {
    const t = now();
    frameNo++;
    if (window.innerWidth !== W || window.innerHeight !== H || (window.devicePixelRatio || 1) !== dpr) resize();
    if (!reduced.matches && lastT) spin += Math.min(t - lastT, 100) * SPIN;
    lastT = t;
    ctx.clearRect(0, 0, W, H);
    ballAlpha = reduced.matches ? +ballShown : ballAlpha + ((ballShown ? 1 : 0) - ballAlpha) * 0.15;
    if (running && ballAlpha > 0.02) drawBall();
    else if (ballGone.length) { const w = ballGone; ballGone = []; w.forEach(r => r()); }
    drawFlights(t);
    flush(t);
    requestAnimationFrame(frame);
  }

  // ---------- public API ----------
  window.Viz = {
    icon, // the kind icons, for app.js too (number strip, duplicate previews)
    // Files found so far, by kind; the ball grows with them until the plan is made.
    found(byType) {
      running = true;
      // After a refresh the plan can arrive first: still take the totals once.
      if (frozen && items.length) return;
      totals = { photo: byType.photo || 0, video: byType.video || 0, document: byType.document || 0 };
      buildItems();
      // Until the plan, say what the empty side will hold.
      if (!cards.size && !colL.firstChild) colL.append(el('p', 'waiting', 'Your folders appear here once the files are checked.'));
    },
    // The folder cards: [{ key, name, section, caption, kind, total }] in stage order.
    plan(list, photos) {
      running = true;
      frozen = true;
      // A new run's photo ids (a plan resent after a folder rename has none: keep the old ones).
      if (photos) { photoIds = photos; tiles.clear(); tileQueue.length = 0; }
      for (const c of cards.values()) c.el.remove();
      cards.clear();
      colL.replaceChildren();
      colR.replaceChildren();
      const sections = [];
      for (const c of list) {
        const last = sections[sections.length - 1];
        if (last && last.name === c.section) last.cards.push(c);
        else sections.push({ name: c.section, cards: [c] });
      }
      const dense = list.length > DENSE_AT;
      colL.classList.toggle('dense', dense);
      colR.classList.toggle('dense', dense);
      // Adds a section (Images, Videos, ...) with its heading and its grid of cards.
      const addSection = (col, s, list, continued) => {
        const sec = el('div', 'section');
        // Content/Section header: the title with its kind icon, and how many folders it holds.
        const h = el('h3');
        const title = el('span', 'title');
        title.append(icon(sectionKind(s.cards)), el('span', null, continued ? `${s.name}, continued` : s.name));
        h.append(title, el('span', 'meta', `${list.length} ${list.length === 1 ? 'folder' : 'folders'}`));
        const grid = el('div', 'cards');
        for (const c of list) {
          const card = { ...c, count: 0, inflight: 0, recent: [], lastThumbs: 0, ...buildCard(c) };
          card.el.style.setProperty('--i', cards.size); // staggers the cards rising in
          cards.set(c.key, card);
          grid.append(card.el);
          dirty.add(card);
        }
        sec.append(h, grid);
        col.append(sec);
      };
      const nLeft = leftCount(sections);
      let placed = 0;
      for (const s of sections) {
        const inLeft = Math.max(0, Math.min(s.cards.length, nLeft - placed));
        if (inLeft) addSection(colL, s, s.cards.slice(0, inLeft), false);
        if (inLeft < s.cards.length) addSection(colR, s, s.cards.slice(inLeft), inLeft > 0);
        placed += s.cards.length;
      }
      onFolders(0);
    },
    move(e) {
      const card = cards.get(e.card);
      const kind = KINDS.includes(e.kind) ? e.kind : 'photo';
      if (!card) return;
      if (!e.reverse) {
        const from = ballPoint(kind);
        moved[kind]++;
        if (reduced.matches || flights.length >= MAX_FLIGHTS) { land(card, e); return; }
        card.inflight++;
        const stagger = Math.min(flights.length, 30) * 6 * Math.random();
        // Only files actually seen flying fetch a thumbnail.
        const img = e.hasThumb ? thumb(e.fileId) : null;
        flights.push({ from, card, e, kind, img, t0: now() + stagger, reverse: false });
      } else {
        const from = slotPoint(card);
        unland(card, e);
        moved[kind] = Math.max(0, moved[kind] - 1);
        if (reduced.matches || flights.length >= MAX_FLIGHTS) return;
        flights.push({ from, card, e, kind, img: null, t0: now(), reverse: true });
      }
    },
    // Catch-up after a refresh: how many files each card holds so far.
    setFilled(map) {
      let sum = 0;
      for (const [k, n] of Object.entries(map)) {
        const card = cards.get(k);
        if (!card) continue;
        card.count = n;
        sum += n;
        dirty.add(card);
      }
      const all = KINDS.reduce((n, k) => n + totals[k], 0);
      for (const k of KINDS) moved[k] = all ? Math.round((totals[k] * sum) / all) : 0;
      onFolders(foldersMade());
    },
    // Resolves once every file in the air has landed.
    settled() {
      return new Promise(r => (flights.length ? settleWaiters.push(r) : r()));
    },
    setOpenable(b) {
      openable = !!b;
      for (const c of cards.values()) {
        c.openEl.disabled = !openable;
        c.el.classList.toggle('openable', openable);
        dirty.add(c);
      }
    },
    // The ending covers the ball's place; files that couldn't move would otherwise show through it.
    showBall(b) { ballShown = !!b; },
    // Fades the sphere out; resolves once it is gone, so a message never appears on top of it.
    hideBall() {
      ballShown = false;
      return new Promise(r => (running && ballAlpha > 0.02 && !reduced.matches ? ballGone.push(r) : r()));
    },
    onOpen(fn) { onOpen = fn; },
    onRename(fn) { onRename = fn; },
    onFolders(fn) { onFolders = fn; },
    folders: foldersMade,
    planned: () => cards.size,
    reset() {
      running = false;
      frozen = false;
      totals = { photo: 0, video: 0, document: 0 };
      moved = { photo: 0, video: 0, document: 0 };
      items = [];
      byKind = { photo: [], video: [], document: [] };
      flights = [];
      cards.clear();
      dirty.clear();
      thumbs.clear();
      colL.replaceChildren();
      colR.replaceChildren();
      openable = false;
      const w = settleWaiters; settleWaiters = [];
      w.forEach(fn => fn());
    },
  };

  readColors();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColors);
  new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  resize();
  requestAnimationFrame(frame);
})();
