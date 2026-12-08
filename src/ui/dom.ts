// Minimal DOM helpers. No framework: three screens do not need one.

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(name.replace(/^on/, ''), value);
    else if (name === 'class') el.className = String(value);
    else if (value === true) el.setAttribute(name, '');
    else el.setAttribute(name, String(value));
  }
  append(el, ...children);
  return el;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

export function clear(el: Element): void {
  el.replaceChildren();
}

/** Lets a wide table scroll sideways on a small screen instead of overflowing the page. */
export function tableWrap(table: HTMLTableElement, className = 'table-wrap'): HTMLElement {
  return h('div', { class: className }, table);
}

/**
 * A data table in Bootstrap's style (`.table`): the first row is the header (<thead>), the
 * others the body (<tbody>). Rows built in script get no implicit <tbody>, and Bootstrap's
 * rules (`.table > * > *`) need it to reach the cells.
 */
export function dataTable(head: HTMLTableRowElement, ...rows: (HTMLTableRowElement | null)[]): HTMLTableElement {
  return dataTableWith({}, head, ...rows);
}

/** Same, with a caption and/or an extra class. */
export function dataTableWith(opts: { caption?: string; class?: string }, head: HTMLTableRowElement, ...rows: (HTMLTableRowElement | null)[]): HTMLTableElement {
  return h(
    'table',
    { class: `table table-sm${opts.class ? ` ${opts.class}` : ''}` },
    opts.caption !== undefined ? h('caption', {}, opts.caption) : null,
    h('thead', {}, head),
    h('tbody', {}, ...rows),
  );
}

/** <kbd> sequence for a combination such as ["Ctrl", "Shift", "P"]. */
export function kbd(keys: readonly string[], label: (k: string) => string = (k) => k): HTMLElement {
  const wrap = h('span', { class: 'combo' });
  keys.forEach((k, i) => {
    if (i > 0) append(wrap, h('span', { class: 'plus' }, '+'));
    append(wrap, h('kbd', {}, label(k)));
  });
  return wrap;
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('fr-CH', { dateStyle: 'short', timeStyle: 'short' });
}

/** Screens return a cleanup function, called when the user navigates away. */
export type Cleanup = () => void;
