import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AA_NORMAL_TEXT, blend, contrastRatio, parseHex } from '../src/ui/contrast.ts';

describe('contrastRatio', () => {
  it('follows the WCAG 2.1 definition', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777', '#777')).toBeCloseTo(1, 5);
    // Reference value: #767676 on white is the classic 4.54:1.
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#ffffff', '#767676')).toBeCloseTo(contrastRatio('#767676', '#ffffff'), 10);
  });

  it('blends a translucent colour over its background', () => {
    expect(blend(parseHex('#ffffff'), parseHex('#000000'), 0.5)).toEqual([127.5, 127.5, 127.5]);
    expect(blend(parseHex('#123456'), parseHex('#abcdef'), 1)).toEqual(parseHex('#123456'));
  });

  it('rejects what is not a hex colour', () => {
    expect(() => parseHex('red')).toThrow();
  });
});

// ----- the real theme colours, read from styles.css -----

const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`Bloc introuvable : ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

function variables(body: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\s*;/gi)) vars[m[1]] = m[2];
  return vars;
}

const light = variables(block(':root'));
const themes: Record<string, Record<string, string>> = {
  clair: light,
  // The dark theme only redefines roles: anything missing falls back to :root.
  sombre: { ...light, ...variables(block(":root[data-theme='dark']")) },
};

const todoOpacity = Number(/\.code span\.todo \{ opacity: ([\d.]+); \}/.exec(css)?.[1]);

/** Text colour / background pairs actually used for text in the app. */
const TEXT_PAIRS: [string, string][] = [
  ['ink', 'paper'],
  ['ink', 'surface'],
  ['graphite', 'paper'],
  ['graphite', 'surface'],
  ['graphite', 'raised'],
  ['red', 'paper'], // save error, wrong answer, exam countdown (last 30 s)
  ['red', 'surface'], // failed exam verdict
  ['green', 'paper'],
  ['green', 'surface'],
  ['green', 'green-wash'], // "Réussie" badge
  ['on-ink', 'ink'], // primary buttons, active tab of a segmented control, chart tooltip
  ['on-red', 'red'], // mistyped character in the code
  ['slab-text', 'slab'],
  ['slab-muted', 'slab'], // end-of-line marker
  ['chart-2', 'surface'], // second curve of the charts (commands), on the chart background
  ['chart-2', 'paper'],
  ['on-ink', 'green'], // rank of the winner on the race track
];

/** Graphical objects / track pairs (exam time bar: fill on its track). */
const NON_TEXT_PAIRS: [string, string][] = [
  ['ink', 'rule'],
  ['red', 'rule'], // last 30 seconds
  // Multiplayer: the cars and lane chips on the track, the player's own car in red,
  // the start lights on the dark slab.
  ...[0, 1, 2, 3, 4, 5].map((i): [string, string] => [`lane-${i}`, 'surface']),
  ['red', 'surface'],
  ['red', 'slab'],
  ['green', 'slab'],
];

/** Lane colours must also be told apart from the player's own red car. */
const LANES = [0, 1, 2, 3, 4, 5].map((i) => `lane-${i}`);

/** VS Code Dark+ token colours used on the slab (see styles.css). */
const TOKENS = ['#6a9955', '#569cd6', '#ce9178', '#b5cea8', '#dcdcaa', '#4ec9b0', '#9cdcfe', '#d4d4d4', '#d7ba7d', '#c586c0'];

describe.each(Object.entries(themes))('thème %s', (_name, vars) => {
  it.each(TEXT_PAIRS)('%s sur %s atteint 4.5:1 (WCAG AA)', (fg, bg) => {
    expect(vars[fg], `--${fg}`).toBeDefined();
    expect(vars[bg], `--${bg}`).toBeDefined();
    expect(contrastRatio(vars[fg], vars[bg])).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  // WCAG 1.4.11: graphical objects (exam time bar) need 3:1 against what is next to them.
  it.each(NON_TEXT_PAIRS)('%s sur %s atteint 3:1 (composant graphique)', (fg, bg) => {
    expect(vars[fg], `--${fg}`).toBeDefined();
    expect(vars[bg], `--${bg}`).toBeDefined();
    expect(contrastRatio(vars[fg], vars[bg])).toBeGreaterThanOrEqual(3);
  });

  it('les voies du multijoueur ont six couleurs distinctes, aucune rouge', () => {
    const colours = LANES.map((l) => vars[l]?.toLowerCase());
    expect(new Set(colours).size).toBe(6);
    expect(colours).not.toContain(vars.red.toLowerCase());
  });

  it('le code encore à taper reste lisible (texte du code atténué)', () => {
    expect(todoOpacity).toBeGreaterThan(0);
    const slab = parseHex(vars.slab);
    const dimmed = blend(parseHex(vars['slab-text']), slab, todoOpacity);
    expect(contrastRatio(dimmed, slab)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  it('les couleurs de syntaxe atteignent 4.5:1 une fois tapées, 3:1 atténuées', () => {
    const slab = parseHex(vars.slab);
    for (const t of TOKENS) {
      expect(contrastRatio(t, vars.slab), t).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(contrastRatio(blend(parseHex(t), slab, todoOpacity), slab), t).toBeGreaterThanOrEqual(3);
    }
  });
});
