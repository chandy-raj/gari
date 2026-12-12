// SPDX-License-Identifier: AGPL-3.0-or-later
// Test entry compiled into a disposable copy only. No development API ships in the extension.
import { h, render } from 'preact';
import { Study, type StudyProps } from '../lib/Study';
const mode = (location.hash.slice(1) || 'dictionary') as StudyProps['mode'];
const target = document.getElementById('app')!;
render(
  h(Study, {
    mode,
    text: 'Mosses',
    title: 'Example',
    url: mode === 'words' ? undefined : 'https://example.org/forest?token=never',
    onClose: () => {
      render(null, target);
      target.textContent = 'Closed';
    },
  }),
  target,
);
