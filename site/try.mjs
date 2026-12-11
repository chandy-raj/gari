// SPDX-License-Identifier: AGPL-3.0-or-later
import { capture, restore } from '../lib/anchor.ts';
import { colors, searchAnnotations } from '../lib/model.ts';

const $ = (id) => document.getElementById(id);
const passage = $('passage');
const original = passage.textContent;
const note = $('note');
const search = $('find');
const status = $('sample-status');
const rows = [];
let active, pending;
$('sample-tools').hidden = false;
$('sample-library').hidden = false;

function selection() {
  const s = window.getSelection();
  if (!s.rangeCount || s.isCollapsed || !s.toString().trim()) return;
  const range = s.getRangeAt(0);
  if (passage.contains(range.commonAncestorContainer)) pending = capture(passage, range);
}
document.addEventListener('selectionchange', selection);
$('sample-tools').addEventListener('pointerdown', selection);
$('sentence').addEventListener('click', () => {
  passage.normalize();
  const start = rows.length ? rows.at(-1).anchor.position.end : 0;
  let from = start > 0 && original[start - 1] !== '.' ? original.indexOf('.', start) + 1 : start;
  while (original[from] === ' ') from++;
  if (from >= original.length) from = 0;
  const end = original.indexOf('.', from) + 1;
  const selected = original.slice(from, end);
  const range = restore(passage, {
    quote: { exact: selected, prefix: '', suffix: '' },
    position: { start: from, end },
  });
  if (!range) return;
  pending = capture(passage, range);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(range);
  status.textContent = 'Sentence selected. Choose a color.';
});
function redraw() {
  passage.textContent = original;
  for (const row of rows) {
    const range = restore(passage, row.anchor);
    if (!range) continue;
    const mark = document.createElement('mark');
    mark.className = row.color;
    range.surroundContents(mark);
  }
}
function renderResults() {
  const results = searchAnnotations(rows, search.value);
  $('results').replaceChildren();
  $('count').textContent = results.length === 1 ? '1 highlight' : results.length + ' highlights';
  for (const row of results) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'result ' + row.color;
    button.textContent = row.anchor.quote.exact;
    button.addEventListener('click', () => edit(row));
    li.append(button);
    if (row.note) {
      const p = document.createElement('p');
      p.textContent = row.note;
      li.append(p);
    }
    $('results').append(li);
  }
}
function edit(row) {
  active = row;
  $('editor').hidden = false;
  $('quote').textContent = row.anchor.quote.exact;
  note.value = row.note;
  note.focus();
}
function highlight(color) {
  selection();
  if (!pending) {
    status.textContent = 'Select text in the sample first.';
    return;
  }
  const { start, end } = pending.position;
  const same = rows.find((row) => row.anchor.position.start === start && row.anchor.position.end === end);
  if (!same && rows.some((row) => start < row.anchor.position.end && end > row.anchor.position.start)) {
    status.textContent = 'Select a passage outside the existing highlight.';
    pending = undefined;
    return;
  }
  const row = same || {
    id: String(rows.length + 1),
    anchor: pending,
    url: '',
    title: 'The bookshop',
    note: '',
    tags: [],
    created: new Date().toISOString(),
  };
  row.color = color;
  if (!same) rows.push(row);
  pending = undefined;
  window.getSelection().removeAllRanges();
  status.textContent = 'Highlight saved in this tab.';
  search.value = '';
  redraw();
  renderResults();
  edit(row);
}
for (const color of colors) $(color).addEventListener('click', () => highlight(color));
$('save').addEventListener('click', () => {
  if (!active) return;
  active.note = note.value;
  renderResults();
  status.textContent = 'Note saved in this tab.';
  $('editor').hidden = true;
  search.focus();
});
search.addEventListener('input', renderResults);
function reset() {
  rows.length = 0;
  active = pending = undefined;
  note.value = search.value = '';
  $('quote').textContent = '';
  $('editor').hidden = true;
  redraw();
  renderResults();
  status.textContent = 'Sample cleared.';
}
$('reset').addEventListener('click', reset);
window.addEventListener('pagehide', reset);
renderResults();
