// Writes the "List of changes" page: problems first, then every file's old and new place, and why.
import fs from 'node:fs';
import path from 'node:path';
import { MONTHS, parseLayout, layoutNeeds } from './planner.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const YEAR_FROM = { photo: 'Date taken', name: 'File name', modified: 'Date modified' };

// The same words as the number strip on screen.
const COUNT_LABELS = { found: 'Files found', moved: 'Sorted', duplicates: 'Duplicates', similar: 'Look-alikes', skipped: 'Left in place', errors: 'Problems' };

// Writes the "List of changes" page: problems first, then every file with where it went and why.
export function writeReport(reportPath, { source, dest, mode = 'move', layout = 'type', files, counts, problems = [] }) {
  const label = k => (k === 'moved' && mode === 'copy' ? 'Copied' : COUNT_LABELS[k] || k);
  const needs = layoutNeeds(layout);
  const byMonth = parseLayout(layout).second === 'month';
  const when = f => (f.month && byMonth ? `${MONTHS[f.month - 1].slice(0, 3)} ${f.year}` : String(f.year));
  // Extra columns: the date and where it came from, and/or the place.
  const extras = [
    needs.dates && { head: byMonth ? 'Date' : 'Year', cell: f => (f.year ? `${when(f)} (${YEAR_FROM[f.yearFrom]})` : '') },
    needs.places && { head: 'Place', cell: f => f.place || (f.kind === 'document' ? '' : 'No location saved') },
  ].filter(Boolean);
  const byId = new Map(files.map(f => [f.id, f]));
  // Name the kept file by where it is now: two different photos can share a name.
  const where = f => (f.target ? path.relative(dest, f.target) : f.name);
  const reason = f =>
    f.dupOf != null ? `Duplicate of ${where(byId.get(f.dupOf))}`
      : f.similarGroup != null ? `Look-alike of ${where(byId.get(f.similarOf))}`
        : 'Sorted';
  const rows = files.filter(f => f.moved).map(f => `<tr><td>${esc(f.name)}</td><td>${esc(path.dirname(f.path))}</td>` +
    `<td>${esc(path.relative(dest, f.target))}</td><td>${esc(reason(f))}</td>` +
    extras.map(x => `<td>${esc(x.cell(f))}</td>`).join('') + '</tr>').join('\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>List of changes</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#1f2328;background:#fff}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #d0d7de;padding:4px 8px;text-align:left;vertical-align:top}
th{background:#f6f8fa}.t{display:flex;gap:24px;flex-wrap:wrap;margin:12px 0 20px}.t b{display:block;font-size:22px}
.problems{border-left:4px solid #b42318;padding:4px 0 4px 14px;margin:0 0 24px}.problems h2{font-size:18px;margin:0 0 6px;color:#b42318}
</style></head><body>
<h1>List of changes</h1>
<p>${mode === 'copy' ? 'Copied' : 'Moved'} from <code>${esc(source)}</code> into <code>${esc(dest)}</code> on ${esc(new Date().toLocaleString())}.</p>
<div class="t">${Object.entries(counts).map(([k, v]) => `<div><b>${v}</b>${esc(label(k))}</div>`).join('')}</div>
${problems.length ? `<section class="problems"><h2>Files that weren't sorted, or were sorted with a problem (${problems.length})</h2><ul>
${problems.map(p => `<li>${esc(p)}</li>`).join('\n')}
</ul></section>` : ''}
<table><thead><tr><th>File</th><th>From</th><th>To</th><th>Why</th>${extras.map(x => `<th>${x.head}</th>`).join('')}</tr></thead><tbody>
${rows}
</tbody></table></body></html>`;
  fs.writeFileSync(reportPath, html);
}
