// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Anchor {
  quote: { type: 'TextQuoteSelector'; exact: string; prefix: string; suffix: string };
  position: { type: 'TextPositionSelector'; start: number; end: number };
  path?: { type: 'XPathSelector'; value: string; offset: number };
}

function textNodes(root: HTMLElement) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest('script, style, noscript, template, input, textarea, select, form, button, [contenteditable], [hidden], [aria-hidden="true"], [data-gari]')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

function xpath(node: Node, root: HTMLElement) {
  const steps: string[] = [];
  for (let current = node; current !== root; current = current.parentNode!) {
    let index = 1;
    for (let sibling = current.previousSibling; sibling; sibling = sibling.previousSibling) index++;
    steps.unshift(`node()[${index}]`);
  }
  return `./${steps.join('/')}`;
}

export function capture(root: HTMLElement, range: Range): Anchor {
  const nodes = textNodes(root);
  if (range.startContainer.nodeType !== Node.TEXT_NODE || range.endContainer.nodeType !== Node.TEXT_NODE) {
    const inside = nodes.filter(node => range.intersectsNode(node));
    if (!inside.length) throw new Error('Select text first.');
    range = range.cloneRange();
    if (range.startContainer.nodeType !== Node.TEXT_NODE) range.setStart(inside[0]!, 0);
    if (range.endContainer.nodeType !== Node.TEXT_NODE) range.setEnd(inside.at(-1)!, inside.at(-1)!.length);
  }
  const index = nodes.indexOf(range.startContainer as Text);
  const endIndex = nodes.indexOf(range.endContainer as Text);
  if (index < 0 || endIndex < 0 || range.collapsed) throw new Error('Select page text to highlight.');
  const text = nodes.map(node => node.data).join('');
  const offset = (index: number) => nodes.slice(0, index).reduce((sum, node) => sum + node.length, 0);
  const start = offset(index) + range.startOffset;
  const end = offset(endIndex) + range.endOffset;
  return {
    quote: { type: 'TextQuoteSelector', exact: text.slice(start, end),
      prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32) },
    position: { type: 'TextPositionSelector', start, end },
    path: { type: 'XPathSelector', value: xpath(range.startContainer, root), offset: range.startOffset },
  };
}

// Resolve every mark against a single document snapshot per paint.
export function passageIndex(root: HTMLElement) {
  const nodes = textNodes(root);
  const text = nodes.map(node => node.data).join('');
  return (anchor: Anchor) => resolveRange(root, nodes, text, anchor);
}

export function restore(root: HTMLElement, anchor: Anchor): Range | null {
  return passageIndex(root)(anchor);
}

function resolveRange(root: HTMLElement, nodes: Text[], text: string, anchor: Anchor): Range | null {
  const { exact, prefix, suffix } = anchor.quote;
  if (!exact) return null;
  const candidates: { start: number; score: number }[] = [];
  for (let start = text.indexOf(exact); start !== -1; start = text.indexOf(exact, start + 1)) {
    const before = text.slice(Math.max(0, start - prefix.length), start);
    const after = text.slice(start + exact.length, start + exact.length + suffix.length);
    candidates.push({ start, score: (prefix && before === prefix ? 1 : 0) + (suffix && after === suffix ? 1 : 0) });
  }
  candidates.sort((a, b) => b.score - a.score);
  const [best, second] = candidates;
  if (!best) return null;
  let start = best.start;
  if (second && best.score === second.score) {
    if (!best.score) return null;
    const tied = candidates.filter(candidate => candidate.score === best.score);
    const previous = tied.find(candidate => candidate.start === anchor.position.start);
    const path = anchor.path;
    if (!previous || !path || !/^\.\/(node\(\)\[\d+\]\/?)+$/.test(path.value)) return null;
    const node = root.ownerDocument.evaluate(path.value, root, null, XPathResult.FIRST_ORDERED_NODE_TYPE).singleNodeValue;
    const index = nodes.indexOf(node as Text);
    if (index < 0 || nodes.slice(0, index).reduce((sum, part) => sum + part.length, 0) + path.offset !== previous.start) return null;
    start = previous.start;
  }
  const end = start + exact.length;
  const range = root.ownerDocument.createRange();
  let offset = 0;
  let started = false;
  for (const node of nodes) {
    if (!started && start < offset + node.length) {
      range.setStart(node, start - offset);
      started = true;
    }
    if (started && end <= offset + node.length) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset += node.length;
  }
  return null;
}
