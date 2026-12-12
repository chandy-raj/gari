// SPDX-License-Identifier: AGPL-3.0-or-later
import { pageUrl, type Annotation } from './model';
import { reactionLabel, reactionNames } from './marks';
import { colorName } from './palette';

export const filterLabels = {
  collection: 'Collection',
  color: 'Color',
  date: 'Date',
  before: 'Before',
  after: 'After',
  domain: 'Site',
  source: 'Source',
  book: 'Book',
  author: 'Author',
  mark: 'Mark',
  status: 'Status',
  title: 'Title',
  note: 'Note',
  text: 'Highlighted text',
  url: 'URL',
  page: 'Saved page',
};
export type Criterion = keyof typeof filterLabels;
export type Criteria = Partial<Record<Criterion, string>>;
export type FilterState = { tags: string[]; every: boolean; criteria: Criteria };
export const emptyFilters = (): FilterState => ({ tags: [], every: true, criteria: {} });
export const hasFilters = (filters: FilterState) =>
  filters.tags.length > 0 || Object.values(filters.criteria).some(Boolean);
export const statusNames = {
  unread: 'Unread',
  later: 'Read later',
  shared: 'Shared',
  orphaned: 'Missing passage',
  private: 'Private',
};
// The search index compares the stored calendar day. Rendering a date-only
// import as a local timestamp would move it a day earlier west of UTC.
export function annotationDay(value: string) {
  const day = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(day.getTime())
    ? day.toLocaleDateString(undefined, {
        dateStyle: 'medium',
        timeZone: 'UTC',
      })
    : '';
}
export function filterLabel(name: Criterion, value: string) {
  if (name === 'color') return colorName(value);
  if (name === 'mark') return reactionLabel(value);
  if (name === 'status') return statusNames[value as keyof typeof statusNames] || value;
  if (name === 'page') return new URL(value).hostname;
  if (['date', 'before', 'after'].includes(name)) return annotationDay(value);
  return value;
}
export const siteOf = (row: Annotation) => new URL(row.url).hostname;
export function markFilters(row: Annotation) {
  const names = reactionNames(row);
  const base = row.mark || (row.anchor ? 'highlight' : '');
  return names.length ? [base, 'symbol', ...names] : [base];
}
export function matchesFilters(row: Annotation, filters: FilterState) {
  const { tags, every, criteria } = filters;
  if (
    tags.length &&
    !(every ? tags.every((tag) => row.tags.includes(tag)) : tags.some((tag) => row.tags.includes(tag)))
  )
    return false;
  for (const [field, value] of Object.entries(criteria)) {
    if (!value) continue;
    switch (field) {
      case 'color':
        if (row.color !== value) return false;
        break;
      case 'domain':
        if (siteOf(row) !== value) return false;
        break;
      case 'page':
        if (pageUrl(row.url) !== value) return false;
        break;
      case 'date':
        if (row.created.slice(0, 10) !== value) return false;
        break;
      case 'before':
        if (row.created.slice(0, 10) >= value) return false;
        break;
      case 'after':
        if (row.created.slice(0, 10) <= value) return false;
        break;
      case 'status':
        if (!Object.hasOwn(statusNames, value) || !row[value as keyof typeof statusNames]) return false;
        break;
      case 'collection':
        if (
          ![...(row.collections ?? []), row.collection].some(
            (path) => path === value || path?.startsWith(value + '/'),
          )
        )
          return false;
        break;
      case 'mark':
        if (!markFilters(row).includes(value)) return false;
        break;
      case 'source':
        if ((row.source || 'web') !== value) return false;
        break;
      default: {
        const content =
          field === 'text'
            ? row.anchor?.quote.exact
            : row[field as 'title' | 'author' | 'book' | 'note' | 'url'];
        if (!content?.toLowerCase().includes(value.toLowerCase())) return false;
      }
    }
  }
  return true;
}

export function linkAddress(input: string) {
  const raw = input.trim();
  if (!raw || /[\s\\\p{Cc}]/u.test(raw) || raw.startsWith('/')) throw Error('Paste a web address.');
  const candidate =
    /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[\w.-]+:\d+(?:\/|$)/.test(raw) ? raw : 'https://' + raw;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw Error('Paste a valid web address.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (!url.hostname.includes('.') && url.hostname !== 'localhost' && !url.hostname.startsWith('['))
  )
    throw Error('Use an HTTP or HTTPS address without login details.');
  return pageUrl(url.href);
}
export function annotatedPages(rows: Annotation[]) {
  const pages = new Map<
    string,
    { url: string; domain: string; title: string; last: string; marks: Annotation[] }
  >();
  for (const row of rows) {
    if (!row.anchor && !row.note.trim() && !row.sticky && row.pin === undefined && !row.image) continue;
    const url = pageUrl(row.url);
    const last = row.updated && row.updated > row.created ? row.updated : row.created;
    const page = pages.get(url) ?? {
      url,
      domain: siteOf(row),
      title: row.title || siteOf(row),
      last,
      marks: [],
    };
    if (last > page.last) {
      page.last = last;
      page.title = row.title || page.title;
    }
    page.marks.push(row);
    pages.set(url, page);
  }
  for (const page of pages.values())
    page.marks.sort((a, b) => Number(!!b.anchor) - Number(!!a.anchor) || b.created.localeCompare(a.created));
  return [...pages.values()].sort((a, b) => b.last.localeCompare(a.last) || a.title.localeCompare(b.title));
}
export type PageGroup = ReturnType<typeof annotatedPages>[number];
