// SPDX-License-Identifier: AGPL-3.0-or-later
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { db } from './db';
import { makeRow } from './migration-common';
import { pageUrl } from './model';

const marker = '#gari-capture=';
type Preview = { url: string; title: string; quote: string };
function cleanUrl(value: string) {
  const url = new URL(pageUrl(value));
  url.search = '';
  return url.href;
}

function readCapture(): Preview | undefined {
  if (!location.hash.startsWith(marker)) return;
  const raw = location.hash.slice(marker.length);
  history.replaceState(null, '', location.pathname);
  try {
    const data = JSON.parse(decodeURIComponent(raw));
    if (typeof data.url !== 'string' || typeof data.title !== 'string' || typeof data.quote !== 'string')
      return;
    return { url: cleanUrl(data.url), title: data.title, quote: data.quote };
  } catch {
    return;
  }
}

function bookmarklet() {
  const destination = new URL(location.pathname, location.origin).href + marker;
  const code =
    '(()=>{if(!/^https?:$/.test(location.protocol))return;' +
    'const data={url:location.origin+location.pathname,title:document.title,quote:String(getSelection()||"").trim()};' +
    'window.open(' +
    JSON.stringify(destination) +
    '+encodeURIComponent(JSON.stringify(data)),"_blank","noopener,noreferrer")})()';
  return 'javascript:' + encodeURIComponent(code);
}

export function Bookmarklet({ reload }: { reload: () => void }) {
  const [preview, setPreview] = useState(readCapture);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (preview) dialog.current?.showModal();
  }, [preview]);
  if (!['https:', 'http:'].includes(location.protocol)) return null;
  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const row = makeRow({
        ...preview,
        source: 'web',
        id: crypto.randomUUID(),
        note: note.current?.value ?? '',
      });
      await db.annotations.add(row);
      setPreview(undefined);
      reload();
      if (!row.note && !row.anchor) setError('Saved to All');
    } catch {
      setError('Save failed. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <details open>
        <summary>Bookmarklet</summary>
        <div class="controls">
          <a draggable href={bookmarklet()} onClick={(e) => e.preventDefault()}>
            Save to Gari
          </a>
          <span>Drag to bookmarks</span>
        </div>
      </details>
      {!preview && error && <output role="status">{error}</output>}
      {preview &&
        createPortal(
          <dialog
            ref={dialog}
            aria-label="Save to Gari"
            onCancel={() => setPreview(undefined)}
            style={{
              border: '1px solid var(--line)',
              borderRadius: '6px',
              maxWidth: 'min(560px,92vw)',
              overflowWrap: 'anywhere',
              padding: '24px',
              background: 'var(--paper)',
              color: 'var(--ink)',
            }}
          >
            <h2>{preview.title}</h2>
            <p>{preview.url}</p>
            {preview.quote && <blockquote>{preview.quote}</blockquote>}
            <textarea ref={note} placeholder="Note" aria-label="Note" />
            {error && <p role="alert">{error}</p>}
            <div class="controls" style={{ marginTop: '16px' }}>
              <button disabled={busy} onClick={confirm}>
                Save
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setPreview(undefined);
                  setError('');
                }}
              >
                Cancel
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
