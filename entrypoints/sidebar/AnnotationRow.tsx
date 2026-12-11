// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState, useMemo, useLayoutEffect, useRef, useId, useEffect } from 'preact/hooks';
import { Tag, Folder, Trash2, Image as ImageIcon, Sticker, Pencil } from 'lucide-preact';
import { QuickOrganize } from '../../lib/QuickOrganize';
import { MemoryEditor } from '../../lib/MemoryEditor';
import { MemoryCaption } from '../../lib/MemoryCaption';
import { db } from '../../lib/db';
import { raster } from '../../lib/share-data';
import { colors, type Annotation } from '../../lib/model';
import { autowrite } from '../../lib/edit';
import { markedPassage, markTitle } from '../../lib/marks';
import { ReactionBar } from '../../lib/ReactionBar';
import { markdown } from '../../lib/markdown';
import { colorName } from '../../lib/palette';
import { trimSymbol } from '../../lib/symbol-text';
import { IconButton, StripIcon } from './IconButton';

export type PanelRow = Annotation & { hasCopy?: boolean; hasImage?: boolean };
export type Editor = 'note' | 'tags' | 'collection' | 'memory' | 'details';
type Changes = Parameters<ReturnType<typeof autowrite>>[0];
interface Props {
  item: PanelRow;
  located: boolean;
  initial?: Editor;
  focusId: number;
  full: boolean;
  previews: boolean;
  choices: () => Promise<Annotation[]>;
  send: (action: string, id?: string, color?: string) => Promise<void>;
  study: (row: Annotation) => void;
  library: (suffix: string) => void;
}

function SavedImage({ id, url }: Pick<Annotation, 'id' | 'url'>) {
  const [thumbnail, display] = useState<string>();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // Keep image bytes in the extension. Only open nearby records in the local vault.
    let live = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!live || !entry?.isIntersecting) return;
        observer.disconnect();
        void db.annotations
          .get(id)
          .then((saved) => {
            if (!live || saved?.url !== url || typeof saved.image !== 'string') return;
            if (saved.image.length <= 8 * 1024 * 1024) display(raster(saved.image));
          })
          .catch(() => {
            // A locked or missing record keeps the local placeholder until the panel reloads.
          });
      },
      { rootMargin: '160px' },
    );
    observer.observe(box.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [id, url]);
  return (
    <span class="saved-thumbnail" ref={box}>
      {thumbnail ? (
        <img src={thumbnail} alt="Saved image" decoding="async" onError={() => display(undefined)} />
      ) : (
        <ImageIcon size={18} aria-label="Saved image" />
      )}
    </span>
  );
}

function Quote({
  text,
  color,
  jump,
  full,
}: {
  text: string;
  color: string;
  jump?: () => void;
  full: boolean;
}) {
  const [expanded, expand] = useState(full);
  const [long, overflow] = useState(false);
  const excerpt = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => expand(full), [full]);
  useLayoutEffect(() => {
    const el = excerpt.current!;
    // Measure the rendered text instead of guessing with a character limit.
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      overflow(el.scrollHeight > 2 * line + 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    let alive = true;
    void document.fonts.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [text]);
  const content = (
    <span id={id} ref={excerpt} class={'excerpt' + (expanded ? ' expanded' : '')}>
      {text}
    </span>
  );
  return (
    <>
      <blockquote class={color}>
        {jump ? (
          <button
            type="button"
            class="passage"
            title="Go to passage"
            onClick={(e) => {
              if (e.isTrusted) jump();
            }}
          >
            {content}
          </button>
        ) : (
          content
        )}
      </blockquote>
      {long && (
        <button
          class="read-toggle"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </>
  );
}

export function AnnotationRow({
  item,
  located,
  initial,
  focusId,
  full,
  previews,
  choices,
  send,
  study,
  library,
}: Props) {
  const [editor, edit] = useState<Editor | undefined>(initial);
  const [options, suggest] = useState<Annotation[]>([]);
  const [status, report] = useState('');
  const [draft, revise] = useState<Partial<PanelRow>>({});
  const row = { ...item, ...draft };
  useEffect(() => {
    // Drop optimistic edits once the page reflects them. Later changes
    // from a sticky or the library must also update this row.
    revise((prev) => {
      const confirmed = Object.keys(prev).filter((key) => {
        const name = key as keyof PanelRow;
        return JSON.stringify(prev[name]) === JSON.stringify(item[name]);
      });
      if (!confirmed.length) return prev;
      const next = { ...prev };
      for (const key of confirmed) delete next[key as keyof PanelRow];
      return next;
    });
  }, [item]);
  const pending = useRef<Changes>({});
  const editorBox = useRef<HTMLDivElement>(null);
  const previousEditor = useRef<Editor | undefined>(undefined);
  const trigger = useRef<HTMLElement | null>(null);
  const id = useId();
  const write = useMemo(
    () =>
      autowrite(item.id, (message) => {
        report(message);
        if (message === 'Saved') {
          pending.current = {};
          void send('panel-refresh', item.id);
        }
      }),
    [item.id],
  );
  function save(changes: Changes) {
    revise((prev) => ({ ...prev, ...changes }));
    pending.current = { ...pending.current, ...changes };
    write({ ...pending.current });
  }
  useLayoutEffect(() => {
    if (initial) edit(initial);
  }, [focusId, initial]);
  useLayoutEffect(() => {
    const opened = editor !== previousEditor.current;
    previousEditor.current = editor;
    // The page consumes its focus request on the next refresh. A save
    // acknowledgement must not send typing back to the first field.
    if (!editor || (!opened && !initial)) return;
    if (editorBox.current?.contains(document.activeElement)) return;
    const field =
      editorBox.current?.querySelector<HTMLElement>('textarea, input') ??
      editorBox.current?.querySelector<HTMLElement>('button');
    if (field !== document.activeElement) field?.focus({ preventScroll: true });
    editorBox.current?.scrollIntoView({ block: 'nearest' });
  }, [editor, initial && focusId]);
  useEffect(() => {
    if (editor !== 'tags' && editor !== 'collection') return;
    let active = true;
    void choices()
      .then((list) => {
        if (active) suggest(list);
      })
      .catch(() => {
        if (active) report('Suggestions unavailable. You can still type a name.');
      });
    return () => {
      active = false;
    };
  }, [editor]);
  function dismiss() {
    edit(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  function toggle(field: Editor) {
    if (editor === field) return dismiss();
    trigger.current = document.activeElement as HTMLElement;
    edit(field);
  }
  const excerpt = row.anchor ? markedPassage(row) : (row.sticky?.paragraph?.quote.exact ?? row.title);
  const quote = (
    <Quote
      text={excerpt}
      color={row.color}
      full={full}
      jump={row.anchor && located ? () => void send('panel-jump', row.id) : undefined}
    />
  );
  const tags = row.tags.map((tag) => '#' + tag).join(' ');
  const paths = (row.collections || [row.collection]).filter(Boolean).join(' · ');
  const unlocated = row.anchor && !located;
  const mark = row.mark && row.mark !== 'highlight' ? markTitle(row) : '';
  const failed =
    status && status !== 'Saved' && status !== 'Saving…' && Object.keys(pending.current).length > 0;
  function field(
    key: 'symbol' | 'meaning' | 'arrowLabel' | 'title' | 'description',
    name: string,
    limit?: number,
  ) {
    return (
      <input
        aria-label={name}
        placeholder={name}
        maxLength={limit}
        value={row[key] || ''}
        onInput={(e) => {
          const input = e.currentTarget;
          if (key === 'symbol' && !e.isComposing) input.value = trimSymbol(input.value);
          if (!e.isComposing) save({ [key]: input.value });
        }}
        onCompositionEnd={(e) => {
          const input = e.currentTarget;
          if (key === 'symbol') input.value = trimSymbol(input.value);
          save({ [key]: input.value });
        }}
      />
    );
  }
  const details =
    (!row.anchor && row.pin === undefined && !row.sticky) || row.mark === 'arrow' || row.mark === 'symbol';
  const icon = (name: string, key: Editor) => ({
    name,
    expanded: editor === key,
    controls: editor === key ? id : undefined,
    action: () => toggle(key),
  });
  return (
    <section
      data-search=""
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && editor) {
          e.stopPropagation();
          e.preventDefault();
          dismiss();
        }
      }}
    >
      {mark && <strong class="mark-name">{mark}</strong>}
      {row.sticky && row.orphaned && (
        <button class="recover" onClick={() => void send('panel-unpin', row.id)}>
          Pin to page
        </button>
      )}
      {row.hasImage ? (
        <div class="image-excerpt">
          <SavedImage id={row.id} url={row.url} />
          <div>{quote}</div>
        </div>
      ) : quote}
      <ReactionBar row={row} toggle={async (name) => { await send('panel-reaction', row.id, name); }} />
      {unlocated && (
        <div class="missing">
          <p>Highlight could not be located.</p>
          <button onClick={() => void send('panel-recover', row.id)}>Reattach</button>
          {(row.hasCopy || row.snapshot) && (
            <button onClick={() => library('#copy-' + row.id)}>Open saved copy</button>
          )}
        </div>
      )}
      {row.note && previews && editor !== 'note' && (
        <div class="markdown" dangerouslySetInnerHTML={{ __html: markdown(row.note) }} />
      )}
      {((tags && editor !== 'tags') || (paths && editor !== 'collection')) && (
        <div class="meta">
          {tags && editor !== 'tags' && <span>{tags}</span>}
          {paths && editor !== 'collection' && (
            <span>
              <Folder aria-hidden="true" size={12} />
              {paths}
            </span>
          )}
        </div>
      )}
      {row.memory && editor !== 'memory' && <MemoryCaption image={row.memory} />}
      <div class="row-actions" role="group" aria-label="Annotation actions">
        <IconButton {...icon('Note', 'note')} className="edge-start" filled={!!row.note}>
          <StripIcon name="sticky" />
        </IconButton>
        <IconButton {...icon('Tags', 'tags')} filled={!!tags}>
          <Tag />
        </IconButton>
        <IconButton {...icon('Collection', 'collection')} filled={!!paths}>
          <Folder />
        </IconButton>
        {row.anchor && !row.private && (
          <IconButton name="Anki" action={() => study(row)}>
            <StripIcon name="anki" />
          </IconButton>
        )}
        {row.anchor && (
          <IconButton {...icon('Stickers', 'memory')} filled={!!row.memory}>
            <Sticker />
          </IconButton>
        )}
        {details && (
          <IconButton {...icon('Edit details', 'details')}>
            <Pencil />
          </IconButton>
        )}
        {row.anchor && (
          <span class={'color-control ' + row.color} data-tip={'Color · ' + colorName(row.color)}>
            <select
              aria-label="Color"
              value={row.color}
              onChange={(e) => {
                if (e.isTrusted) void send('panel-color', row.id, e.currentTarget.value);
              }}
            >
              {colors.map((name) => (
                <option key={name} value={name}>
                  {colorName(name)}
                </option>
              ))}
            </select>
          </span>
        )}
        <output role="status" class={status.length > 9 ? 'detail-status' : ''}>
          {failed ? '' : status}
        </output>
        <IconButton
          className="danger edge-end"
          name="Remove"
          action={() => {
            if (
              !(row.note || row.tags.length || paths || row.memory) ||
              confirm('Remove this annotation and its note?')
            )
              void send('remove', row.id);
          }}
        >
          <Trash2 />
        </IconButton>
      </div>
      {editor && (
        <div ref={editorBox} class="editor" id={id}>
          {editor === 'note' && (
            <textarea
              rows={3}
              aria-label="Note"
              placeholder="Add a note"
              value={row.note}
              spellcheck={false}
              onInput={(e) => save({ note: e.currentTarget.value })}
            />
          )}
          {(editor === 'tags' || editor === 'collection') && (
            <QuickOrganize key={editor} field={editor} row={row} rows={options} save={save} />
          )}
          {editor === 'memory' && (
            <MemoryEditor
              row={row}
              dismiss={dismiss}
              updated={(memory) => {
                revise((prev) => ({ ...prev, memory }));
                report(memory ? 'Saved' : 'Removed');
                void send('panel-refresh', row.id);
                dismiss();
              }}
            />
          )}
          {editor === 'details' &&
            (row.mark === 'symbol' ? (
              <>
                {field('symbol', 'Margin symbol')}
                {field('meaning', 'Symbol meaning', 80)}
              </>
            ) : row.mark === 'arrow' ? (
              field('arrowLabel', 'Arrow label', 200)
            ) : (
              <>
                {field('title', 'title')}
                {field('description', 'description')}
              </>
            ))}
        </div>
      )}
      {failed && (
        <div role="alert" class="missing">
          {status}
          <button onClick={() => write({ ...pending.current })}>Retry</button>
          {pending.current.note !== undefined && (
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(row.note)
                  .then(() => report('Draft copied. Retry to save.'))
                  .catch(() => {
                    edit('note');
                    requestAnimationFrame(() => editorBox.current?.querySelector('textarea')?.select());
                    report('Select Copy to keep this draft.');
                  })
              }
            >
              Copy draft
            </button>
          )}
        </div>
      )}
    </section>
  );
}
