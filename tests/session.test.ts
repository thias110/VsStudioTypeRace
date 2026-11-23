import { describe, expect, it } from 'vitest';
import type { Shortcut } from '../src/data/schema.ts';
import {
  ShortcutPrompt,
  canPracticeForReal,
  recognitionChoices,
  shuffle,
  summarizeAttempts,
} from '../src/engine/session.ts';

function sc(id: string, keys: string[], extra: Partial<Shortcut> = {}): Shortcut {
  return {
    id,
    ide: 'vscode',
    os: 'windows',
    keys,
    action: id,
    category: 'édition',
    difficulty: 1,
    browserCapturable: true,
    source: 'https://code.visualstudio.com/',
    ...extra,
  };
}

/** Deterministic pseudo-random generator for shuffles. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe('ShortcutPrompt', () => {
  it('validates a single combination', () => {
    const p = new ShortcutPrompt(sc('dup', ['Shift', 'Alt', 'ArrowDown']), 0);
    expect(p.press(['Shift', 'Alt', 'ArrowDown'])).toBe('correct');
  });

  it('rejects a wrong combination', () => {
    const p = new ShortcutPrompt(sc('dup', ['Shift', 'Alt', 'ArrowDown']), 0);
    expect(p.press(['Alt', 'ArrowDown'])).toBe('wrong');
    expect(p.press(['Shift', 'Alt', 'ArrowDown'])).toBe('ignored');
  });

  it('handles chords step by step', () => {
    const p = new ShortcutPrompt(sc('comment', ['Ctrl', 'K'], { chord: ['Ctrl', 'C'] }), 0);
    expect(p.press(['Ctrl', 'K'])).toBe('next-step');
    expect(p.stepIndex).toBe(1);
    expect(p.press(['Ctrl', 'C'])).toBe('correct');
    expect(p.pressedSteps).toEqual([['Ctrl', 'K'], ['Ctrl', 'C']]);
  });

  it('fails a chord whose second step is wrong', () => {
    const p = new ShortcutPrompt(sc('comment', ['Ctrl', 'K'], { chord: ['Ctrl', 'C'] }), 0);
    p.press(['Ctrl', 'K']);
    expect(p.press(['C'])).toBe('wrong');
  });

  it('ignores lone modifiers', () => {
    const p = new ShortcutPrompt(sc('x', ['Ctrl', 'X']), 0);
    expect(p.press(null)).toBe('ignored');
    expect(p.press(['Ctrl', 'X'])).toBe('correct');
  });
});

describe('canPracticeForReal', () => {
  it('excludes browser-reserved and layout-dependent shortcuts', () => {
    expect(canPracticeForReal(sc('a', ['Ctrl', 'D']))).toBe(true);
    expect(canPracticeForReal(sc('b', ['Ctrl', 'W'], { browserCapturable: false }))).toBe(false);
    expect(canPracticeForReal(sc('c', ['Ctrl', '/']))).toBe(false);
    expect(canPracticeForReal(sc('d', ['Ctrl', 'K'], { chord: ['Ctrl', '/'] }))).toBe(false);
  });
});

describe('recognitionChoices', () => {
  const label = (s: Shortcut) => s.keys.join('+');
  const pool = [
    sc('t', ['Ctrl', 'W'], { browserCapturable: false }),
    sc('a', ['Ctrl', 'A']),
    sc('b', ['Ctrl', 'B'], { category: 'navigation' }),
    sc('c', ['Ctrl', 'C']),
    sc('c2', ['Ctrl', 'C']),
    sc('d', ['Ctrl', 'D']),
  ];

  it('returns the answer plus 3 distinct distractors', () => {
    const choices = recognitionChoices(pool[0], pool, label, seeded(1));
    expect(choices).toHaveLength(4);
    expect(choices).toContain(pool[0]);
    expect(new Set(choices.map(label)).size).toBe(4);
  });

  it('prefers distractors from the same category', () => {
    const choices = recognitionChoices(pool[0], pool, label, seeded(7));
    expect(choices.some((c) => c.id === 'b')).toBe(false);
  });
});

describe('shuffle', () => {
  it('keeps every element and does not mutate the input', () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffle(input, seeded(3));
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('summarizeAttempts', () => {
  it('averages the time of correct answers only', () => {
    const s = summarizeAttempts([
      { shortcutId: 'a', mode: 'real', correct: true, timeMs: 1000, answer: '' },
      { shortcutId: 'b', mode: 'real', correct: false, timeMs: 9000, answer: '' },
      { shortcutId: 'c', mode: 'real', correct: true, timeMs: 2000, answer: '' },
    ]);
    expect(s).toEqual({ attempts: 3, correct: 2, successRate: 2 / 3, averageCorrectMs: 1500 });
  });

  it('handles an empty session', () => {
    expect(summarizeAttempts([])).toEqual({ attempts: 0, correct: 0, successRate: 0, averageCorrectMs: 0 });
  });
});
