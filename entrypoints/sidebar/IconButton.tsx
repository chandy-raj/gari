// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentChildren } from 'preact';
import { annotationIcons } from '../../lib/annotation-icons';

export function StripIcon({ name }: { name: keyof typeof annotationIcons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={annotationIcons[name]} />
    </svg>
  );
}

interface Props {
  name: string;
  children: ComponentChildren;
  action: () => void;
  expanded?: boolean;
  filled?: boolean;
  disabled?: boolean;
  className?: string;
  controls?: string;
}
export function IconButton({
  name,
  children,
  action,
  expanded,
  filled,
  disabled,
  className = '',
  controls,
}: Props) {
  return (
    <button
      type="button"
      class={'icon-control ' + className}
      aria-label={name}
      data-tip={name}
      aria-expanded={expanded}
      aria-controls={controls}
      disabled={disabled}
      data-filled={filled || undefined}
      onClick={(event) => {
        if (event.isTrusted) action();
      }}
    >
      {children}
    </button>
  );
}
