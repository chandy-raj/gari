// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { Annotation } from './model';
import { annotationDay, type PageGroup } from './library-view';
import { markedPassage } from './marks';
import { MapPin } from 'lucide-preact';

function Passage({
  row,
  title,
  openPassage,
}: {
  row: Annotation;
  title: string;
  openPassage: (row: Annotation) => void;
}) {
  const exact = row.anchor?.quote.exact;
  const native = row.source === 'pdf' || (location.protocol.endsWith('-extension:') && !row.kindleUrl);
  if (native)
    return (
      <button class="page-link" onClick={() => openPassage(row)}>
        {title}
      </button>
    );
  const href =
    row.kindleUrl ||
    row.url +
      (exact && !row.url.includes('#') ? '#:~:text=' + encodeURIComponent(exact).replaceAll('-', '%2D') : '');
  return (
    <a class="page-link" href={href} target="_blank" rel="noopener noreferrer">
      {title}
    </a>
  );
}
export function AnnotatedPages({ pages, filter }: { pages: PageGroup[]; filter: (domain: string) => void }) {
  const [error, report] = useState('');
  async function openPassage(row: Annotation) {
    report('');
    if (row.source === 'pdf') {
      window.dispatchEvent(new CustomEvent('gari:open-pdf', { detail: { url: row.url, page: row.pdfPage } }));
      return;
    }
    try {
      const result = await browser.runtime.sendMessage({ kind: 'open-annotation', id: row.id });
      if (!result?.ok) report(result?.error || 'Could not open this passage. Check site access.');
    } catch {
      report('Could not open this passage. Reopen the library and try again.');
    }
  }
  return (
    <div class="results page-groups">
      {error && <p role="alert">{error}</p>}
      {pages.map((page) => (
        <article key={page.url}>
          <div class="meta">
            <button
              class="site-filter"
              aria-label={'Filter site ' + page.domain}
              onClick={() => filter(page.domain)}
            >
              <MapPin />
              {page.domain}
            </button>
            <span>
              {page.marks.length} {page.marks.length === 1 ? 'mark' : 'marks'}
            </span>
            <time dateTime={page.last} title="Last annotation">
              {annotationDay(page.last)}
            </time>
          </div>
          <Passage row={page.marks[0]!} title={page.title} openPassage={openPassage} />
          {page.marks.length > 1 && (
            <details>
              <summary>Choose a passage</summary>
              {page.marks.map((row, i) => (
                <Passage
                  key={row.id}
                  row={row}
                  title={markedPassage(row) || row.note || 'Mark ' + (i + 1)}
                  openPassage={openPassage}
                />
              ))}
            </details>
          )}
        </article>
      ))}
    </div>
  );
}
