// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef } from 'preact/hooks';
import { BookOpen, BookOpenCheck, NotebookPen, FileText, Share2 } from 'lucide-preact';

export type MenuPoint = { x: number; y: number };
export const menuPoint = (button: HTMLButtonElement) => {
  const rect = button.getBoundingClientRect();
  return { x: rect.right, y: rect.bottom + 4 };
};
type Props = {
  point: MenuPoint;
  close: (focus?: boolean) => void;
  hasNote: boolean;
  unread: boolean;
  edit: () => void;
  toggle: () => void;
  notes?: () => void;
  copy?: () => void;
  share?: () => void;
};
export function CardMenu({ point, close, hasNote, unread, edit, toggle, notes, copy, share }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = menu.current!;
    const box = root.getBoundingClientRect();
    root.style.left = Math.max(8, Math.min(point.x - box.width, window.innerWidth - box.width - 8)) + 'px';
    root.style.top = Math.max(8, Math.min(point.y, window.innerHeight - box.height - 8)) + 'px';
    root.querySelector('button')?.focus({ preventScroll: true });
    const outside = (e: Event) => {
      if (
        root.contains(e.target as Node) ||
        (e.target instanceof Element &&
          e.target.closest('[data-card-trigger]') ===
            root.parentElement?.querySelector('[data-card-trigger]'))
      )
        return;
      close(false);
    };
    // A delayed scroll event from bringing the trigger into view may arrive
    // after the click. Dismiss only if the viewport has actually moved since then.
    const { scrollX, scrollY, innerHeight, innerWidth } = window;
    const dismiss = () => {
      if (
        window.scrollX !== scrollX ||
        window.scrollY !== scrollY ||
        window.innerHeight !== innerHeight ||
        window.innerWidth !== innerWidth
      )
        close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [point]);
  const commands = [
    { label: hasNote ? 'Edit note' : 'Add note', icon: NotebookPen, run: edit },
    { label: unread ? 'Mark read' : 'Mark unread', icon: BookOpenCheck, run: toggle },
    { label: 'Notes view', icon: FileText, run: notes },
    { label: 'Open offline copy', icon: BookOpen, run: copy },
    { label: 'Share', icon: Share2, run: share },
  ];
  return (
    <div
      ref={menu}
      class="card-menu"
      role="menu"
      aria-label="Card actions"
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          close();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const choices = [...menu.current!.querySelectorAll('button')];
        const at = choices.indexOf(document.activeElement as HTMLButtonElement);
        choices[
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? choices.length - 1
              : (at + choices.length + (e.key === 'ArrowDown' ? 1 : -1)) % choices.length
        ]?.focus();
      }}
    >
      {commands.map(
        ({ label, icon: Icon, run }) =>
          run && (
            <button
              key={label}
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                run();
              }}
            >
              <Icon />
              {label}
            </button>
          ),
      )}
    </div>
  );
}
