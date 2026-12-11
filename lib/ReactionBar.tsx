// SPDX-License-Identifier: AGPL-3.0-or-later
import { SmilePlus } from 'lucide-preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { glyphs, reactionNames } from './marks';
import type { Annotation } from './model';
import './reaction-bar.css';

type Name = Lowercase<keyof typeof glyphs>;
const choices = Object.entries(glyphs).map(([label, emoji]) => ({
  name: label.toLowerCase() as Name,
  label,
  emoji,
}));

type Props = { row: Annotation; toggle: (name: Name) => Promise<void> };

export function ReactionBar({ row, toggle }: Props) {
  if (!row.anchor || (row.mark && row.mark !== 'highlight')) return null;
  return <Reactions key={row.id} row={row} toggle={toggle} />;
}

function Reactions({ row, toggle }: Props) {
  const [open, show] = useState(false);
  const [busy, working] = useState(false);
  const [error, report] = useState('');
  const picker = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const id = useId();
  const selected = reactionNames(row);
  const active = selected.map((name) => choices.find((choice) => choice.name === name)!);

  function dismiss(restore = false) {
    show(false);
    if (restore) add.current?.focus({ preventScroll: true });
  }
  async function change(name: Name) {
    if (busy) return;
    working(true);
    report('');
    try {
      await toggle(name);
    } catch {
      report('Could not save reaction. Try again.');
    } finally {
      working(false);
    }
  }
  useLayoutEffect(() => {
    if (!open) return;
    const panel = picker.current!;
    const trigger = add.current!;
    // The top layer keeps the picker above scrolling cards and sidebar containers.
    panel.showPopover?.();
    const anchor = trigger.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const left = anchor.left + (anchor.width - box.width) / 2;
    const above = anchor.top - box.height - 6;
    panel.style.left = Math.max(6, Math.min(left, innerWidth - box.width - 6)) + 'px';
    panel.style.top =
      Math.max(6, above >= 6 ? above : Math.min(anchor.bottom + 6, innerHeight - box.height - 6)) + 'px';
    panel.querySelector('button')?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!panel.contains(target) && !trigger.contains(target)) dismiss();
    };
    const moved = () => dismiss();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('resize', moved);
    window.addEventListener('scroll', moved);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('resize', moved);
      window.removeEventListener('scroll', moved);
    };
  }, [open]);

  return (
    <div
      class="gari-reactions"
      role="group"
      aria-label="Reactions"
      data-empty={!active.length || undefined}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          dismiss(true);
        }
      }}
    >
      {active.map(({ name, emoji, label }) => (
        <button
          key={name}
          type="button"
          class="reaction-chip"
          title={label}
          aria-label={`Remove ${label} reaction`}
          aria-disabled={busy}
          onClick={() => {
            add.current?.focus({ preventScroll: true });
            void change(name);
          }}
        >
          {emoji}
        </button>
      ))}
      <button
        key="add"
        type="button"
        ref={add}
        class="reaction-add"
        aria-label="Add reaction"
        title="Add reaction"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => show(!open)}
      >
        <SmilePlus aria-hidden="true" size={16} />
      </button>
      {open && (
        <div
          key="picker"
          id={id}
          ref={picker}
          popover="manual"
          role="group"
          aria-label="Choose a reaction"
          class="reaction-picker"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
              return;
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll('button')];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const delta = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
            const next = (index + delta + buttons.length) % buttons.length;
            buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : next]?.focus();
          }}
        >
          {choices.map(({ name, emoji, label }) => (
            <button
              type="button"
              key={name}
              title={label}
              aria-label={label}
              aria-pressed={selected.includes(name)}
              aria-disabled={busy}
              onClick={() => void change(name)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
