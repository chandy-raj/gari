// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect } from 'vitest';
import { safeStyle } from '../lib/custom-css';

it('only emits allowlisted reading selectors and bounded declarations', () => {
  expect(safeStyle('blockquote { font-size: 20px; line-height: 1.8; }')).toBe(
    'blockquote { font-size: 20px; line-height: 1.8; }',
  );
  expect(safeStyle('article, .snapshot { padding: 24px; }')).toContain('padding: 24px');
  expect(safeStyle('')).toBe('');
});
it('rejects the entire stylesheet when a rule can fetch data, select secrets or obscure controls', () => {
  for (const attempt of [
    '@import "https://example.invalid";',
    'p { color: url(https://example.invalid) }',
    'a[href^=secret] { display: none }',
    'article { background: image-set("https://example.invalid") }',
    'blockquote { color: \\75rl(bad) }',
    'blockquote { color: u/**/rl(bad) }',
    'article { --token: 4px; }',
    'article { font-size: var(--token) }',
    'article { padding: -50px }',
    'article { margin: 99999px }',
    'article { opacity: 0 }',
    'input { color: red }',
    '@font-face{}',
    'article { font-size: 0px }',
    'blockquote{font-size:20px}body{position:fixed}',
    'article{font-size:20px!important}',
    'article{font-size:20px} /*',
    'article{padding:0}\0',
    'article { font-size: 16px; </style><script>bad()</script> }',
    'blockquote{padding:0px}'.repeat(300),
  ])
    expect(() => safeStyle(attempt), attempt).toThrow();
});
