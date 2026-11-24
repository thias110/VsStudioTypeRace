// Hand-written SVG time chart (no library): one point per session, placed on a real time
// axis. Tooltips follow the mouse and the keyboard (the chart is focusable: arrows move from
// point to point), and the active point is read out by screen readers through a live region.
const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY_MS = 86_400_000;

export interface ChartPoint {
  /** Epoch milliseconds. */
  t: number;
  v: number;
  /** What the point is (snippet title…), added to the tooltip. */
  label?: string;
}

export interface Series {
  points: ChartPoint[];
  /** Any CSS colour, including var(--token), so the chart follows the theme. */
  color: string;
  label: string;
  dots?: boolean;
  width?: number;
  /** A trend line (moving average): drawn dashed, skipped by the tooltip. */
  trend?: boolean;
}

export interface ChartOptions {
  /** Accessible name of the chart. */
  title: string;
  /** Axis labels. */
  formatY: (v: number) => string;
  /** Value in the tooltip (defaults to formatY). */
  formatValue?: (v: number) => string;
  /** Lower bound of the y axis (0 by default); the top is rounded up from the data. */
  yMin?: number;
  /** Fixed top of the y axis (e.g. 100 for a percentage). */
  yMax?: number;
}

// ----- pure helpers (tested) -----

/** Smallest "round" number (1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten) at or above `v`. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v - 1e-9) return m * p;
  return 10 * p;
}

/** Number of intervals (4 or 5) that splits the axis into round steps (4 when none does). */
export function axisIntervals(min: number, max: number): number {
  for (const n of [4, 5]) {
    const step = (max - min) / n;
    if (step > 0 && Math.abs(niceCeil(step) - step) < 1e-9 * Math.max(1, step)) return n;
  }
  return 4;
}

/** `count` evenly spaced moments from `min` to `max` (one moment when they are equal). */
export function timeTicks(min: number, max: number, count: number): number[] {
  if (!(max > min) || count < 2) return [min];
  return Array.from({ length: count }, (_, i) => min + ((max - min) * i) / (count - 1));
}

/** Index of the point whose x is closest to `x` (xs sorted ascending); -1 for an empty list. */
export function nearestIndex(xs: readonly number[], x: number): number {
  if (xs.length === 0) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
}

/** Date label of an axis tick: the time of day when the chart spans less than two days. */
export function formatTick(t: number, spanMs: number): string {
  const d = new Date(t);
  if (spanMs < 2 * DAY_MS) return d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
  if (spanMs > 300 * DAY_MS) return d.toLocaleDateString('fr-CH', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' });
}

function formatMoment(t: number): string {
  return new Date(t).toLocaleString('fr-CH', { dateStyle: 'medium', timeStyle: 'short' });
}

// ----- rendering -----

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

interface Stop {
  t: number;
  v: number;
  series: Series;
  label?: string;
}

/**
 * The chart, its legend and its tooltip in one block. The SVG is redrawn at the real width of
 * the block (ResizeObserver) so the axis labels keep a readable size on a phone.
 */
export function timeChart(series: Series[], opts: ChartOptions): HTMLElement {
  const formatValue = opts.formatValue ?? opts.formatY;
  const height = 230;
  const pad = { left: 52, right: 16, top: 14, bottom: 30 };
  const all = series.flatMap((s) => s.points);
  const tMin = Math.min(...all.map((p) => p.t));
  const tMax = Math.max(...all.map((p) => p.t));
  const yMin = opts.yMin ?? 0;
  const yMax = opts.yMax ?? yMin + niceCeil(Math.max(yMin + 1, ...all.map((p) => p.v)) * 1.05 - yMin);
  const stops: Stop[] = series
    .filter((s) => !s.trend)
    .flatMap((s) => s.points.map((p) => ({ t: p.t, v: p.v, series: s, label: p.label })))
    .sort((a, b) => a.t - b.t);

  const wrap = document.createElement('div');
  wrap.className = 'chart';
  const legend = document.createElement('ul');
  legend.className = 'chart-legend';
  for (const s of series) {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = s.trend ? 'swatch trend' : 'swatch';
    sw.style.setProperty('--swatch', s.color);
    sw.setAttribute('aria-hidden', 'true');
    li.append(sw, s.label);
    legend.append(li);
  }
  const plot = document.createElement('div');
  plot.className = 'chart-plot';
  plot.tabIndex = 0;
  plot.setAttribute('role', 'group');
  plot.setAttribute('aria-roledescription', 'graphique');
  plot.setAttribute('aria-label', `${opts.title}. ${stops.length} point${stops.length > 1 ? 's' : ''} : flèches gauche et droite pour les parcourir, Début et Fin pour le premier et le dernier.`);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');
  // Read out when the active point changes from the keyboard.
  const live = document.createElement('div');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  plot.append(tip);
  wrap.append(legend, plot, live);

  let width = 640;
  let svg: SVGSVGElement | null = null;
  let marker: SVGGElement | null = null;
  let active = -1;
  const x = (t: number) => pad.left + (tMax === tMin ? 0.5 : (t - tMin) / (tMax - tMin)) * (width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * (height - pad.top - pad.bottom);

  function draw(): void {
    const next = el('svg', { viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true', focusable: 'false' });
    const intervals = axisIntervals(yMin, yMax);
    for (let i = 0; i <= intervals; i++) {
      const v = yMin + ((yMax - yMin) * i) / intervals;
      next.append(el('line', { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v), class: 'grid' }));
      const label = el('text', { x: pad.left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' });
      label.textContent = opts.formatY(v);
      next.append(label);
    }
    const ticks = tMax === tMin ? [tMin] : timeTicks(tMin, tMax, Math.max(2, Math.min(6, Math.floor((width - pad.left - pad.right) / 90))));
    ticks.forEach((t, i) => {
      const anchor = ticks.length === 1 ? 'middle' : i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
      const label = el('text', { x: x(t), y: height - 8, 'text-anchor': anchor, class: 'axis' });
      label.textContent = formatTick(t, tMax - tMin);
      next.append(label);
    });
    for (const s of series) {
      if (s.points.length === 0) continue;
      const points = s.points.map((p) => `${x(p.t)},${y(p.v)}`).join(' ');
      next.append(el('polyline', { points, fill: 'none', style: `stroke: ${s.color}`, 'stroke-width': s.width ?? 1.5, 'stroke-linejoin': 'round', 'stroke-dasharray': s.trend ? '6 4' : 'none' }));
      if (s.dots) for (const p of s.points) next.append(el('circle', { cx: x(p.t), cy: y(p.v), r: 3, style: `fill: ${s.color}` }));
    }
    marker = el('g', { class: 'marker' });
    next.append(marker);
    if (svg) svg.replaceWith(next);
    else plot.prepend(next);
    svg = next;
    show(active, false);
  }

  function show(i: number, announce: boolean): void {
    active = i;
    if (!marker) return;
    marker.replaceChildren();
    if (i < 0 || i >= stops.length) {
      tip.hidden = true;
      return;
    }
    const s = stops[i];
    marker.append(
      el('line', { x1: x(s.t), x2: x(s.t), y1: pad.top, y2: height - pad.bottom, class: 'marker-rule' }),
      el('circle', { cx: x(s.t), cy: y(s.v), r: 6, style: `stroke: ${s.series.color}`, class: 'marker-dot' }),
    );
    const text = `${formatMoment(s.t)} · ${s.series.label} : ${formatValue(s.v)}${s.label ? ` · ${s.label}` : ''}`;
    tip.textContent = text;
    tip.hidden = false;
    const left = (x(s.t) / width) * 100;
    tip.style.left = `${left}%`;
    tip.style.top = `${(y(s.v) / height) * 100}%`;
    tip.classList.toggle('flip', left > 60);
    tip.classList.toggle('center', left > 35 && left <= 60);
    if (announce) live.textContent = `Point ${i + 1} sur ${stops.length} : ${text}`;
  }

  plot.addEventListener('keydown', (e) => {
    if (stops.length === 0) return;
    let i: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = Math.min(stops.length - 1, active + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = active < 0 ? stops.length - 1 : Math.max(0, active - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = stops.length - 1;
    else if (e.key === 'Escape') {
      show(-1, false);
      return;
    } else return;
    e.preventDefault();
    show(i, true);
  });
  plot.addEventListener('focus', () => {
    if (active < 0 && stops.length) show(stops.length - 1, true);
  });
  plot.addEventListener('blur', () => show(-1, false));
  plot.addEventListener('mousemove', (e) => {
    if (!svg || stops.length === 0) return;
    const box = svg.getBoundingClientRect();
    const i = nearestIndex(stops.map((s) => x(s.t)), ((e.clientX - box.left) / box.width) * width);
    if (i !== active) show(i, false);
  });
  plot.addEventListener('mouseleave', () => {
    if (document.activeElement !== plot) show(-1, false);
  });

  draw();
  if (typeof ResizeObserver !== 'undefined') {
    // Redrawn on the next frame: redrawing inside the callback changes the observed height
    // and makes the browser report a "ResizeObserver loop" error.
    let pending = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const w = Math.round(plot.clientWidth);
        if (w > 0 && Math.abs(w - width) > 4) {
          width = Math.max(280, w);
          draw();
        }
      });
    }).observe(plot);
  }
  return wrap;
}
