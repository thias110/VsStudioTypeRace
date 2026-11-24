// Leitner boxes on screen: 5 pips per item, and the spread of a pool over the boxes.
import { MAX_BOX } from '../engine/srs.ts';
import type { Box } from '../engine/srs.ts';
import { h } from './dom.ts';

export function boxText(box: Box | null): string {
  return box === null ? 'Jamais vu' : `Boîte ${box} sur ${MAX_BOX}`;
}

/** Five pips, filled up to the box; the text is read by screen readers and shown on hover. */
export function boxPips(box: Box | null): HTMLElement {
  const label = boxText(box);
  return h(
    'span',
    { class: `box-pips${box === null ? ' unseen' : ''}`, role: 'img', 'aria-label': label, title: label },
    ...Array.from({ length: MAX_BOX }, (_, i) => h('i', { class: box !== null && i < box ? 'on' : '' })),
  );
}

/** \"Boîte 2 → 3\" after an answer. */
export function boxMove(before: Box | null, after: Box): string {
  if (before === null) return `Nouvelle carte : boîte ${after}`;
  if (before === after) return `Reste en boîte ${after}`;
  return `Boîte ${before} → ${after}`;
}

/** One line per box with its count, plus the items never seen. */
export function boxSpread(counts: { boxes: number[]; unseen: number }): HTMLElement {
  const total = counts.boxes.reduce((a, b) => a + b, 0) + counts.unseen;
  return h(
    'ul',
    { class: 'box-spread', 'aria-label': 'Répartition dans les boîtes' },
    ...counts.boxes.map((n, i) =>
      h('li', {}, h('span', { class: 'box-name' }, `Boîte ${i + 1}`), h('strong', {}, String(n)), h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: `width:${total ? (n / total) * 100 : 0}%` }))),
    ),
    h('li', { class: 'unseen' }, h('span', { class: 'box-name' }, 'Jamais vus'), h('strong', {}, String(counts.unseen)), h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: `width:${total ? (counts.unseen / total) * 100 : 0}%` }))),
  );
}
