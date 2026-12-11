// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'preact/hooks';
import { bindReadingStyle, saveReadingStyle } from './reading-style';

export function Appearance() {
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => bindReadingStyle(setSource), []);
  async function apply(raw: string) {
    setBusy(true);
    try {
      await saveReadingStyle(raw);
      setStatus(raw.trim() ? 'Style applied' : 'Theme restored');
    } catch (error) {
      setStatus(
        error instanceof Error && error.message === 'Unsupported CSS'
          ? 'Unsupported CSS. Your previous style is unchanged.'
          : 'Could not save this style.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Custom CSS</summary>
      <label>
        Reading style
        <textarea
          maxLength={4096}
          value={source}
          spellcheck={false}
          autoComplete="off"
          onInput={(event) => {
            setSource(event.currentTarget.value);
            setStatus('');
          }}
        />
      </label>
      <p>
        Reading text only. Use article, blockquote, .snapshot, .note, .source or mark. Adjust font size,
        weight, line height or spacing.
      </p>
      <div class="controls">
        <button disabled={busy} onClick={() => void apply(source)}>
          Apply style
        </button>
        <button disabled={busy} onClick={() => void apply('')}>
          Reset style
        </button>
        {status && <span role="status">{status}</span>}
      </div>
    </details>
  );
}
