// SPDX-License-Identifier: AGPL-3.0-or-later
import type { JSX } from 'preact';

const ink = '#352e41';
const cream = '#fffdf5';
const coral = '#fe7979';
const lemon = '#ffda66';

function face(x: number, y: number, mood: 'happy' | 'sleepy' | 'curious' | 'proud' = 'happy') {
  return (
    <g transform={`translate(${x} ${y})`} fill={ink} stroke="none">
      <ellipse cx="-15" cy="5" rx="4.5" ry="3" fill="#ff9291" />
      <ellipse cx="15" cy="5" rx="4.5" ry="3" fill="#ff9291" />
      {mood === 'sleepy' || mood === 'proud' ? (
        <path
          d={mood === 'sleepy' ? 'M-14 -1q4 5 8 0M6 -1q4 5 8 0' : 'M-14 1q4 -6 8 0M6 1q4 -6 8 0'}
          stroke={ink}
          stroke-width="3.5"
          fill="none"
        />
      ) : (
        <>
          <ellipse cx="-10" rx="3" ry="4.5" />
          <ellipse cx="10" rx="3" ry="4.5" />
        </>
      )}
      {mood === 'curious' ? (
        <ellipse cy="6" rx="3" ry="3.5" />
      ) : (
        <path d="M-4 4Q0 10 4 4" stroke={ink} stroke-width="3" fill="none" />
      )}
    </g>
  );
}

// Outline each silhouette once so the sticker stays legible on both themes.
// Each drawing is self-contained for the offline canvas and flashcard export.
function sticker(title: string, shape: string, fill: string, details: () => JSX.Element) {
  return {
    title,
    art: () => (
      <svg
        width="96"
        height="96"
        viewBox="0 0 96 96"
        stroke={ink}
        stroke-width="4"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
        aria-hidden="true"
      >
        <path d={shape} stroke={cream} stroke-width="11" fill={cream} />
        <path d={shape} fill={fill} />
        {details()}
      </svg>
    ),
  };
}

export const studyStickers = [
  sticker(
    'Bright idea',
    'M34 65C34 57 20 56 20 36a28 28 0 1 1 56 0c0 20-14 21-14 29v8q0 9-9 9a6 6 0 0 1-10 0q-9 0-9-9Z',
    lemon,
    () => (
      <>
        <path d="M30 30q2-8 10-11" stroke={cream} stroke-width="6" />
        <path d="M34 64h28v9q0 9-9 9a6 6 0 0 1-10 0q-9 0-9-9Z" fill="#9babe6" />
        <path d="M35 73l19-3" stroke-width="3" />
        {face(48, 40, 'proud')}
      </>
    ),
  ),
  sticker(
    'Review time',
    'M19 30C1 20 21 1 32 12l3 6q13-5 26 0l3-6c11-11 31 8 13 18a34 34 0 0 1-3 42l4 7q-1 10-10 6l-5-5q-15 7-30 0l-5 5q-9 4-10-6l4-7a34 34 0 0 1-3-42Z',
    coral,
    () => (
      <>
        <circle cx="48" cy="49" r="34" />
        <circle cx="48" cy="49" r="27" fill={cream} stroke-width="3" />
        <path d="M48 29v14l10-6" />
        {face(48, 54)}
      </>
    ),
  ),
  sticker(
    'Flashcards',
    'M15 19L62 9q8-1 9 7l2 10 8 1q7 1 6 9l-6 42q-1 8-9 7l-48-7q-7-1-6-9l1-4q-3-1-4-6L8 29q-2-8 7-10Z',
    '#a5a2fd',
    () => (
      <>
        <path d="M13 39l11 20 4-31 45-2" fill="#8882d5" stroke="none" />
        <path d="M32 20l49 7q7 1 6 9l-6 42q-1 8-9 7l-48-7q-7-1-6-9l6-42q1-8 8-7Z" fill="#fff0bb" />
        <path d="M33 31l20 3" stroke="#ef9270" stroke-width="5" />
        <g transform="rotate(8 53 54)">{face(53, 53)}</g>
      </>
    ),
  ),
  sticker(
    'Study buddy',
    'M17 19q0-10 10-10h43q7 0 7 7v45q0 5-5 5v10q7 1 5 6-1 4-7 4H29q-12 0-12-12Z',
    '#84dfca',
    () => (
      <>
        <path d="M27 11v52" stroke="#4eacaa" stroke-width="5" />
        <path d="M17 74q0-11 12-11h43v13H30" fill={cream} />
        <path d="M49 64v21l7-5 7 5V64Z" fill={coral} stroke-width="3" />
        <path d="M35 20h15" stroke={cream} stroke-width="5" />
        {face(50, 39)}
      </>
    ),
  ),
  sticker(
    'Curious cat',
    'M13 43l2-24q1-9 9-5l15 10q9-2 18 0l15-10q8-4 9 5l2 24C94 68 75 82 48 82S2 68 13 43Z',
    '#ffbb79',
    () => (
      <>
        <path d="M22 34l1-11 9 6ZM74 34l-1-11-9 6Z" fill="#ec8188" stroke="none" />
        <path d="M38 27l2 7m8-8v10m10-9-2 7" stroke="#c5744b" stroke-width="5" />
        <path d="M25 60l-11-2m12 9-9 3m54-10 11-2m-12 9 9 3" stroke-width="3" />
        <path d="M32 41l6-3m20 3 6 3" stroke-width="3" />
        {face(48, 54, 'curious')}
      </>
    ),
  ),
  sticker(
    'Gold star',
    'M41 13q7-13 14 0l10 18 16 3q13 2 4 13L72 61l3 17q2 12-11 6l-16-8-16 8q-13 6-11-6l3-17L11 47q-9-11 4-13l16-3Z',
    lemon,
    () => (
      <>
        <path d="M30 74l18-8 18 8" stroke="#f7ab42" stroke-width="5" />
        <path d="M47 20l-5 10" stroke={cream} stroke-width="6" />
        {face(48, 47, 'proud')}
      </>
    ),
  ),
  sticker(
    'Sleep on it',
    'M56 11C28 3 8 25 9 49c1 23 19 40 43 38 17-1 28-11 33-24q3-8-5-7C51 62 41 33 58 18q5-5-2-7Z',
    '#c6b0ff',
    () => (
      <>
        <path d="M20 38q4-11 14-15" stroke={cream} stroke-width="6" />
        <g transform="rotate(25 37 55)">{face(37, 55, 'sleepy')}</g>
        <path d="M74 12l4 10 9 4-9 4-4 10-4-10-9-4 9-4Z" fill={lemon} stroke={cream} stroke-width="6" />
        <path d="M74 12l4 10 9 4-9 4-4 10-4-10-9-4 9-4Z" fill={lemon} stroke-width="3" />
      </>
    ),
  ),
  sticker(
    'Progress',
    'M41 44C22 44 12 34 11 17q22-4 34 12Q54 8 84 10 83 39 54 43v5h20q5 0 5 5v6q0 4-6 4l-4 17q-1 7-8 7H35q-7 0-8-7l-4-17q-6 0-6-4v-6q0-5 5-5h19Z',
    '#9bdf8f',
    () => (
      <>
        <path d="M28 30l16 12 21-18" stroke="#39876b" stroke-width="4" />
        <path
          d="M22 48h52q5 0 5 5v6q0 4-6 4l-4 17q-1 7-8 7H35q-7 0-8-7l-4-17q-6 0-6-4v-6q0-5 5-5Z"
          fill="#ffae7c"
        />
        <path d="M24 59h48" stroke="#d37157" stroke-width="3" />
        {face(48, 69)}
      </>
    ),
  ),
  sticker(
    'Focus timer',
    'M27 26l-4-11q12-2 20 5l4-11q5-5 9 0l-1 10q8-7 20-4l-6 11c11 4 18 14 18 29 0 20-16 31-39 31S9 75 9 55c0-15 7-25 18-29Z',
    '#ff786f',
    () => (
      <>
        <path
          d="M27 26l-4-11q12-2 20 5l4-11q5-5 9 0l-1 10q8-7 20-4l-6 11 5 9-17-3-9 9-9-9-17 3Z"
          fill="#90d586"
        />
        <path d="M18 49q1-5 6-8" stroke={cream} stroke-width="5" />
        {face(48, 53)}
        <path d="M13 69h70M48 69v9m-14-9v5m28-5v5" stroke-width="3" />
      </>
    ),
  ),
  sticker(
    'Busy bee',
    'M22 36C4 18 26 1 41 19l7 11 7-11C70 1 92 18 74 36q14 10 12 24-2 20-30 21l-8 6-8-6Q12 80 10 60 8 46 22 36Z',
    '#aae8f5',
    () => (
      <>
        <path d="M22 36q26-9 52 0 14 10 12 24-2 20-30 21l-8 6-8-6Q12 80 10 60 8 46 22 36Z" fill={lemon} />
        <path
          d="M27 36q-13 17 1 40-8-2-12-7-8-18 0-28Zm42 0q13 17-1 40 8-2 12-7 8-18 0-28Z"
          fill={ink}
          stroke="none"
        />
        {face(48, 53, 'proud')}
      </>
    ),
  ),
  sticker(
    'Remember',
    'M28 21q20-18 40 0c15-6 23 9 18 28-3 13-11 21-21 16l-5 3c1 8 7 7 10 1 9-3 13 5 8 11-11 13-32 9-35-9l-12-6C21 70 13 62 10 49 5 30 13 15 28 21Z',
    '#a0c5f9',
    () => (
      <>
        <path d="M23 31q-10-2-6 15 4 13 11 11m45-26q10-2 6 15-4 13-11 11" fill="#f5abab" stroke="none" />
        <path d="M28 21q-12 20 3 44m37-44q12 20-3 44M43 71l-2-11m19 8-2-9" />
        <path d="M40 24q5-4 12-3" stroke={cream} stroke-width="5" />
        <path d="M48 66l3-1m0 9 3-1" stroke="#5788c1" stroke-width="3" />
        {face(48, 44)}
      </>
    ),
  ),
  sticker(
    'Experiment',
    'M35 20q-9 0-7-8 1-4 6-4h28q5 0 6 4 2 8-7 8v16l24 37q5 13-10 13H21Q6 86 11 73l24-37Z',
    '#d6f3ff',
    () => (
      <>
        <path d="M35 20h26" />
        <path d="M24 53q10-8 22-2t25 0l14 22q5 13-10 13H21Q6 86 11 73Z" fill="#72dec7" />
        <circle cx="44" cy="38" r="4" fill="#72dec7" stroke="none" />
        <circle cx="53" cy="30" r="3" fill="#72dec7" stroke="none" />
        {face(48, 66)}
      </>
    ),
  ),
];
