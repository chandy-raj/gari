// SPDX-License-Identifier: AGPL-3.0-or-later
import { BookOpen, ChevronDown, ChevronUp, X } from 'lucide-preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Reflection } from './Reflection';
import type { Annotation } from './model';
import './offline-reader.css';

interface Props {
  row: Annotation;
  rows: Annotation[];
  onClose: () => void;
  reload?: () => void;
}

type Hit = { start: number; end: number; color: Annotation['color'] };
const spaces = (text: string) => text.replace(/\s+/g, ' ');

// A snapshot can omit the navigation and add paragraph separators, so the
// original document offset is only a tiebreaker after surrounding text.
function locate(text: string, anchor: NonNullable<Annotation['anchor']>) {
  const exact = spaces(anchor.quote.exact).trim();
  if (!exact) return;
  const first = text.indexOf(exact);
  if (first < 0) return;
  const prefix = spaces(anchor.quote.prefix || '').slice(-32);
  const suffix = spaces(anchor.quote.suffix || '').slice(0, 32);
  const offset = anchor.position?.start ?? 0;
  let best = first;
  let bestScore = -1;
  for (let i = first; i !== -1; i = text.indexOf(exact, i + 1)) {
    const end = i + exact.length;
    let before = 0;
    let after = 0;
    while (before < prefix.length && text[i - before - 1] === prefix[prefix.length - before - 1]) before++;
    while (after < suffix.length && text[end + after] === suffix[after]) after++;
    const score = before + after;
    if (score > bestScore || (score === bestScore && Math.abs(i - offset) < Math.abs(best - offset))) {
      best = i;
      bestScore = score;
    }
    if (score === prefix.length + suffix.length && i === offset) break;
  }
  return { start: best, end: best + exact.length };
}

function readingCopy(snapshot: string, title: string, rows: Annotation[]) {
  const paragraphs = snapshot.split(/\n+/).map((part) => spaces(part).trim()).filter(Boolean);
  const text = paragraphs.join(' ');
  const startsWithTitle = paragraphs[0] === spaces(title).trim();
  // Adjacent DOM blocks can have no whitespace between their text nodes.
  // Only build the second index if a normal lookup needs that fallback.
  let joined: string | undefined;
  const breaks: number[] = [];
  function originalOffset(offset: number) {
    let left = 0;
    let right = breaks.length;
    while (left < right) {
      const middle = Math.floor((left + right) / 2);
      if (breaks[middle]! <= offset) left = middle + 1;
      else right = middle;
    }
    return offset + left;
  }
  const hits: Hit[] = [];
  for (const item of rows) {
    if (!item.anchor) continue;
    let range = locate(text, item.anchor);
    if (!range && paragraphs.length > 1) {
      if (joined === undefined) {
        joined = paragraphs.join('');
        let offset = 0;
        for (let i = 0; i < paragraphs.length - 1; i++) {
          offset += paragraphs[i]!.length;
          breaks.push(offset);
        }
      }
      const flat = locate(joined, item.anchor);
      if (flat) range = { start: originalOffset(flat.start), end: originalOffset(flat.end - 1) + 1 };
    }
    if (range) hits.push({ ...range, color: item.color });
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  // Render each character once. An overlapping passage may extend a previous
  // highlight, but duplicate or fully covered passages need no additional tag.
  const spans: Hit[] = [];
  let through = 0;
  for (const hit of hits) {
    if (hit.end <= through) continue;
    spans.push({ ...hit, start: Math.max(hit.start, through) });
    through = hit.end;
  }
  let start = 0;
  let index = 0;
  const content = paragraphs.map((paragraph, line) => {
    const end = start + paragraph.length;
    let cursor = start;
    const pieces = [];
    while (index < spans.length && spans[index]!.start < end) {
      const hit = spans[index]!;
      if (hit.start > cursor) pieces.push(text.slice(cursor, hit.start));
      cursor = Math.max(cursor, hit.start);
      const stop = Math.min(end, hit.end);
      if (cursor < stop)
        pieces.push(
          <mark key={index} class={hit.color} data-passage={index}>
            {text.slice(cursor, stop)}
          </mark>,
        );
      cursor = stop;
      if (hit.end > end) break;
      index++;
    }
    if (cursor < end) pieces.push(text.slice(cursor, end));
    start = end + 1;
    if (!line && startsWithTitle) return <h2 key={line} dir="auto">{pieces}</h2>;
    return <p key={line} dir="auto">{pieces}</p>;
  });
  return { content, count: spans.length, startsWithTitle };
}

export function OfflineReader({ row, rows, onClose, reload }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [current, select] = useState(-1);
  const { content, count, startsWithTitle } = useMemo(
    () => readingCopy(row.snapshot || '', row.title, rows),
    [row.snapshot, row.title, rows],
  );
  const source = useMemo(() => {
    try {
      return new URL(row.url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }, [row.url]);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const trigger = document.activeElement;
    modal.showModal();
    body.current?.focus({ preventScroll: true });
    return () => {
      if (modal.open) modal.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    if (current < 0) return;
    const active = body.current?.querySelectorAll('[data-passage="' + current + '"]');
    active?.forEach((mark) => mark.setAttribute('aria-current', 'true'));
    return () => active?.forEach((mark) => mark.removeAttribute('aria-current'));
  }, [current, content]);

  function close() {
    dialog.current?.close();
    onClose();
  }
  function step(direction: number) {
    const index = current < 0 ? (direction > 0 ? 0 : count - 1) : (current + direction + count) % count;
    const passage = body.current?.querySelector<HTMLElement>('[data-passage="' + index + '"]');
    passage?.scrollIntoView({ block: 'center', inline: 'nearest' });
    select(index);
  }
  return (
    <dialog
      class="offline-reader"
      ref={dialog}
      aria-label="Offline copy"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div class="offline-toolbar">
        <BookOpen aria-hidden="true" />
        <span>Offline copy</span>
        <div class="offline-tools">
          {count > 0 && (
            <>
              <span aria-live="polite">
                {current < 0 ? count + (count === 1 ? ' highlight' : ' highlights') : current + 1 + ' / ' + count}
              </span>
              <button type="button" aria-label="Previous highlight" title="Previous highlight" onClick={() => step(-1)}>
                <ChevronUp aria-hidden="true" />
              </button>
              <button type="button" aria-label="Next highlight" title="Next highlight" onClick={() => step(1)}>
                <ChevronDown aria-hidden="true" />
              </button>
            </>
          )}
          <button type="button" aria-label="Close offline copy" title="Close offline copy" onClick={close}>
            <X aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="offline-scroll" ref={body} tabIndex={0} role="region" aria-label="Saved page text">
        <div class="offline-page">
          {source && <div class="offline-source">{source}</div>}
          {!startsWithTitle && <h2 dir="auto">{row.title || source || 'Saved page'}</h2>}
          <div class="snapshot" dir="auto">{content}</div>
          {reload && (
            <div class="offline-reflection">
              <Reflection key={row.id} row={row} reload={reload} />
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
