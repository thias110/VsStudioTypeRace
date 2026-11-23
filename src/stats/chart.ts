// Tiny hand-written SVG line chart (no library): one point per session.
const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Series {
  values: number[];
  /** Any CSS colour, including var(--token), so the chart follows the theme. */
  color: string;
  label: string;
  dots?: boolean;
  width?: number;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export function lineChart(series: Series[], formatY: (v: number) => string): SVGSVGElement {
  const width = 640;
  const height = 220;
  const pad = { left: 48, right: 12, top: 12, bottom: 28 };
  const all = series.flatMap((s) => s.values);
  const count = Math.max(...series.map((s) => s.values.length), 1);
  const max = Math.max(...all, 1) * 1.1;
  const min = 0;
  const x = (i: number) => pad.left + (count === 1 ? 0.5 : i / (count - 1)) * (width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - min) / (max - min)) * (height - pad.top - pad.bottom);

  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img' });
  for (let t = 0; t <= 4; t++) {
    const v = min + ((max - min) * t) / 4;
    svg.append(el('line', { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v), style: 'stroke: var(--rule-soft)' }));
    const label = el('text', { x: pad.left - 6, y: y(v) + 4, 'text-anchor': 'end', style: 'fill: var(--graphite)', 'font-size': 11 });
    label.textContent = formatY(v);
    svg.append(label);
  }
  const xLabel = el('text', { x: width - pad.right, y: height - 6, 'text-anchor': 'end', style: 'fill: var(--graphite)', 'font-size': 11 });
  xLabel.textContent = `${count} session${count > 1 ? 's' : ''}`;
  svg.append(xLabel);

  series.forEach((s, si) => {
    if (s.values.length === 0) return;
    const points = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    svg.append(el('polyline', { points, fill: 'none', style: `stroke: ${s.color}`, 'stroke-width': s.width ?? 1.5, 'stroke-linejoin': 'round' }));
    if (s.dots) s.values.forEach((v, i) => svg.append(el('circle', { cx: x(i), cy: y(v), r: 3, style: `fill: ${s.color}` })));
    const legend = el('text', { x: pad.left + 8 + si * 160, y: pad.top + 12, style: `fill: ${s.color}`, 'font-size': 12, 'font-weight': 600 });
    legend.textContent = s.label;
    svg.append(legend);
  });
  return svg;
}
