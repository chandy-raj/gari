// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Annotation } from './model';
import { raster, type Copy, type Selection } from './share-data';

export function Fields({
  value,
  change,
  rows,
  rich = false,
  page = false,
  disabled = false,
}: {
  value: Selection;
  change: (next: Selection) => void;
  rows: Annotation[];
  rich?: boolean;
  page?: boolean;
  disabled?: boolean;
}) {
  const field = (id: keyof Selection, label: string) => (
    <label>
      <input
        type="checkbox"
        checked={value[id]}
        onChange={(e) => change({ ...value, [id]: e.currentTarget.checked })}
      />{' '}
      {label}
    </label>
  );
  return (
    <fieldset disabled={disabled} style={{ border: 0, padding: 0, minWidth: 0 }}>
      <legend>Include in this copy</legend>
      <div class="controls">
        {rows.some((row) => !!row.note && !row.sticky && row.pin === undefined) &&
          field('notes', 'Include notes')}
        {rows.some((row) => row.sticky || row.pin !== undefined) && field('stickies', 'Include stickies')}
        {field('source', 'Include source title and URL')}
        {rich && rows.some((row) => !!raster(row.image)) && field('images', 'Include images')}
        {rich && field('legend', 'Include color key')}
        {page && rows.some((row) => !!row.snapshot) && field('page', 'Include saved page text')}
      </div>
    </fieldset>
  );
}
export function RecipientCopy({ items }: { items: Copy[] }) {
  return (
    <div style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
      {items.map((item, index) => {
        const at = item.quote ? item.snapshot.indexOf(item.quote) : -1;
        return (
          <div key={index}>
            {item.title && <strong>{item.title}</strong>}
            {item.url && <div>{item.url}</div>}
            {at < 0 ? (
              <div>
                {item.quote && <mark class={item.color}>{item.quote}</mark>}
                {item.snapshot && <p>{item.snapshot}</p>}
              </div>
            ) : (
              <p>
                {item.snapshot.slice(0, at)}
                <mark class={item.color}>{item.quote}</mark>
                {item.snapshot.slice(at + item.quote.length)}
              </p>
            )}
            {item.note && <p>{item.note}</p>}
            {raster(item.image) && <img style={{ maxWidth: '100%' }} src={item.image} alt="Shared image" />}
            {!!item.legend?.length && (
              <aside aria-label="Color key">{item.legend.map(([k, v]) => k + ' · ' + v).join(' / ')}</aside>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Review({ items, recipient }: { items: Copy[]; recipient: string }) {
  return (
    <section
      aria-label="Recipient preview"
      style={{ padding: '12px 0', maxHeight: '22rem', overflow: 'auto' }}
    >
      <strong>Preview · {recipient}</strong>
      {items.length ? (
        <RecipientCopy items={items} />
      ) : (
        <p>No highlights selected. Choose what to include.</p>
      )}
    </section>
  );
}
