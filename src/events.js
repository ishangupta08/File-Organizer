// Event bus + Server-Sent Events broadcasting.
const clients = new Set();
const listeners = new Set();

// Catch-up state so a page refresh mid-job can rebuild the picture.
const state = { phase: null, counts: null, found: null, filled: {}, plan: null, mode: null };

// Sends an event to every open page, and keeps the latest state for pages that connect later.
export function emit(name, data) {
  if (name === 'phase') state.phase = data.phase;
  if (name === 'plan') state.plan = data;
  if (name === 'mode') state.mode = data;
  if (name === 'counts') state.counts = data;
  if (name === 'files-found') state.found = data;
  if (name === 'filled') state.filled = data; // a full recount (after a folder rename)
  if (name === 'move') state.filled[data.card] = Math.max(0, (state.filled[data.card] || 0) + (data.reverse ? -1 : 1));
  const msg = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
  for (const fn of listeners) fn(name, data);
}

// For tests and logging: receive every emitted event.
export function onEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Forgets the last run's state (after Undo or a crash), so a new page starts clean.
export function resetState() {
  state.phase = null;
  state.counts = null;
  state.found = null;
  state.filled = {};
  state.plan = null;
  state.mode = null;
}

// Returns a function that sends at most every `ms`; the last value is always delivered.
export function throttle(name, ms) {
  let last = 0, pending = null, timer = null;
  // Sends the newest progress now and notes when.
  const fire = () => {
    timer = null;
    last = Date.now();
    const data = pending; pending = null;
    emit(name, typeof data === 'function' ? data() : data);
  };
  // Throttled send: keeps only the newest data and sends it at most every few hundred ms.
  const send = data => {
    pending = data;
    if (timer) return;
    const wait = Math.max(0, last + ms - Date.now());
    if (wait === 0) fire(); else timer = setTimeout(fire, wait);
  };
  send.flush = () => {
    if (timer) { clearTimeout(timer); fire(); }
  };
  return send;
}

// The live connection a page keeps open (Server-Sent Events): sends the current state, then every event.
export function sseHandler(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');
  if (state.mode) res.write(`event: mode\ndata: ${JSON.stringify(state.mode)}\n\n`);
  if (state.plan) res.write(`event: plan\ndata: ${JSON.stringify(state.plan)}\n\n`);
  if (state.phase) res.write(`event: phase\ndata: ${JSON.stringify({ phase: state.phase })}\n\n`);
  if (state.found) res.write(`event: files-found\ndata: ${JSON.stringify(state.found)}\n\n`);
  if (state.counts) res.write(`event: counts\ndata: ${JSON.stringify(state.counts)}\n\n`);
  if (Object.keys(state.filled).length) res.write(`event: filled\ndata: ${JSON.stringify(state.filled)}\n\n`);
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
}
