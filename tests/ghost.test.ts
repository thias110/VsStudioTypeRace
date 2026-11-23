import { describe, expect, it } from 'vitest';
import { compareToBest, ghostProgress, personalBest } from '../src/engine/ghost.ts';

const runs = [
  { itemId: 'php-a', durationMs: 30_000, wpm: 40 },
  { itemId: 'php-a', durationMs: 24_000, wpm: 50 },
  { itemId: 'php-b', durationMs: 10_000, wpm: 90 },
  { itemId: 'php-a', durationMs: 0, wpm: 0 },
];

describe('ghost', () => {
  it('keeps the fastest finished run of the same item', () => {
    expect(personalBest(runs, 'php-a')?.durationMs).toBe(24_000);
    expect(personalBest(runs, 'php-c')).toBeNull();
  });

  it('moves the ghost at a steady pace and stops at the finish', () => {
    const best = { durationMs: 20_000 };
    expect(ghostProgress(best, 0)).toBe(0);
    expect(ghostProgress(best, 5_000)).toBe(0.25);
    expect(ghostProgress(best, 40_000)).toBe(1);
    expect(ghostProgress(null, 5_000)).toBeNull();
  });

  it('tells a first run, a new record and a slower run apart', () => {
    expect(compareToBest(20_000, null)).toEqual({ kind: 'first' });
    expect(compareToBest(20_000, { durationMs: 24_000 })).toEqual({ kind: 'record', gainedMs: 4_000 });
    expect(compareToBest(26_500, { durationMs: 24_000 })).toEqual({ kind: 'slower', lostMs: 2_500 });
  });
});
