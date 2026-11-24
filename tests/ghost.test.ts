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

  it('follows the real pace of the best run with checkpoints, linearly between them', () => {
    // 100 characters: a fast first half (2 s), then a slow second half (8 s).
    const best = { durationMs: 10_000, chars: 100, paceCheckpointsMs: [400, 800, 1200, 1600, 2000, 3600, 5200, 6800, 8400, 10_000] };
    expect(ghostProgress(best, 0)).toBe(0);
    expect(ghostProgress(best, 200)).toBeCloseTo(0.05);
    expect(ghostProgress(best, 2000)).toBeCloseTo(0.5);
    expect(ghostProgress(best, 2800)).toBeCloseTo(0.55);
    expect(ghostProgress(best, 10_000)).toBe(1);
    expect(ghostProgress(best, 20_000)).toBe(1);
    // Ahead of a steady pace at the same moment.
    expect(ghostProgress(best, 2000)!).toBeGreaterThan(ghostProgress({ durationMs: 10_000 }, 2000)!);
  });

  it('places checkpoints of a short text on whole characters', () => {
    // 4 characters typed at 100, 400, 700 and 1000 ms: the 1st checkpoint is already 1 character (25 %).
    const best = { durationMs: 1000, chars: 4, paceCheckpointsMs: [100, 100, 400, 400, 400, 700, 700, 1000, 1000, 1000] };
    expect(ghostProgress(best, 50)).toBeCloseTo(0.125);
    expect(ghostProgress(best, 100)).toBeCloseTo(0.25);
    expect(ghostProgress(best, 250)).toBeCloseTo(0.375);
  });

  it('falls back to a steady pace for older runs or unusable checkpoints', () => {
    expect(ghostProgress({ durationMs: 20_000, paceCheckpointsMs: [] }, 5_000)).toBe(0.25);
    expect(ghostProgress({ durationMs: 20_000, paceCheckpointsMs: [5_000, 1_000] }, 5_000)).toBe(0.25);
    expect(ghostProgress({ durationMs: 20_000, paceCheckpointsMs: [1_000, 30_000] }, 5_000)).toBe(0.25);
  });

  it('never goes backwards', () => {
    const best = { durationMs: 5_000, chars: 37, paceCheckpointsMs: [300, 900, 1000, 1000, 2500, 2600, 3900, 4000, 4900, 4990] };
    let last = 0;
    for (let t = 0; t <= 6_000; t += 37) {
      const g = ghostProgress(best, t)!;
      expect(g).toBeGreaterThanOrEqual(last);
      last = g;
    }
    expect(last).toBe(1);
  });

  it('tells a first run, a new record and a slower run apart', () => {
    expect(compareToBest(20_000, null)).toEqual({ kind: 'first' });
    expect(compareToBest(20_000, { durationMs: 24_000 })).toEqual({ kind: 'record', gainedMs: 4_000 });
    expect(compareToBest(26_500, { durationMs: 24_000 })).toEqual({ kind: 'slower', lostMs: 2_500 });
  });
});
