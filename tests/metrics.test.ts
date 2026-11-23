import { describe, expect, it } from 'vitest';
import { accuracy, average, round, wpm } from '../src/engine/metrics.ts';

describe('wpm', () => {
  it('uses 5 characters per word', () => {
    expect(wpm(250, 60_000)).toBe(50);
    expect(wpm(100, 30_000)).toBe(40);
  });

  it('returns 0 for no time or no characters', () => {
    expect(wpm(0, 1000)).toBe(0);
    expect(wpm(10, 0)).toBe(0);
    expect(wpm(10, -5)).toBe(0);
  });
});

describe('accuracy', () => {
  it('is correct keystrokes over total keystrokes', () => {
    expect(accuracy(9, 10)).toBe(0.9);
    expect(accuracy(0, 4)).toBe(0);
  });

  it('is perfect when nothing was typed', () => {
    expect(accuracy(0, 0)).toBe(1);
  });
});

describe('helpers', () => {
  it('average handles empty lists', () => {
    expect(average([])).toBe(0);
    expect(average([1, 2, 3])).toBe(2);
  });

  it('round keeps the requested decimals', () => {
    expect(round(12.345, 1)).toBe(12.3);
    expect(round(0.98765, 4)).toBe(0.9877);
  });
});
