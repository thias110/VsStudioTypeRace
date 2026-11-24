import { describe, expect, it } from 'vitest';
import type { Shortcut, Snippet } from '../src/data/schema.ts';
import {
  WEAK_BOOST,
  buildWeakQueue,
  itemWeights,
  missedCharDensity,
  missedCharWeights,
  scoreShortcuts,
  weakShortcuts,
  weightedPick,
} from '../src/engine/weakness.ts';
import type { ShortcutAttempt } from '../src/engine/session.ts';
import type { SessionResult, ShortcutSessionResult, TypingSessionResult } from '../src/storage/repository.ts';

const attempt = (shortcutId: string, correct: boolean, timeMs: number): ShortcutAttempt => ({
  shortcutId, mode: 'real', correct, timeMs, answer: '',
});

const shortcutSession = (attempts: ShortcutAttempt[]): ShortcutSessionResult => ({
  kind: 'shortcuts', id: Math.random().toString(36), date: '2026-11-20T10:00:00Z', ide: 'vscode', mode: 'real', attempts,
});

const typingSession = (errorsByChar: Record<string, number>): TypingSessionResult => ({
  kind: 'typing', id: Math.random().toString(36), date: '2026-11-20T10:00:00Z', itemId: 'x', language: 'php',
  chars: 10, durationMs: 1000, wpm: 50, accuracy: 0.9, totalKeystrokes: 10, correctKeystrokes: 9, errorsByChar,
});

const sc = (id: string) => ({ id }) as unknown as Shortcut;
const snippet = (id: string, code: string): Snippet => ({ id, language: 'php', title: id, difficulty: 1, tags: ['x'], code });

/** Deterministic random numbers in [0, 1). */
function seeded(seed = 1): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe('scoreShortcuts', () => {
  it('is empty without history', () => {
    expect(scoreShortcuts([])).toEqual([]);
    expect(weakShortcuts([])).toEqual([]);
    expect(missedCharWeights([]).size).toBe(0);
  });

  it('ranks by error rate, then slowness', () => {
    const sessions: SessionResult[] = [
      shortcutSession([
        attempt('ok', true, 1000), attempt('ok', true, 1000),
        attempt('missed', false, 3000), attempt('missed', true, 1000),
        attempt('slow', true, 2500), attempt('slow', true, 2500),
        attempt('never', false, 4000),
      ]),
      typingSession({ ';': 2 }),
    ];
    const scores = scoreShortcuts(sessions);
    expect(scores.map((s) => s.shortcutId)).toEqual(['never', 'missed', 'slow', 'ok']);
    expect(scores.find((s) => s.shortcutId === 'missed')!.errorRate).toBe(0.5);
    // Median of the correct times: 1000, 1000, 2500 -> 1000. "slow" is 2.5x: slowness capped at 1.
    expect(scores.find((s) => s.shortcutId === 'slow')!.score).toBe(0.5);
    expect(scores.find((s) => s.shortcutId === 'ok')!.score).toBe(0);
    expect(weakShortcuts(sessions).map((s) => s.shortcutId)).toEqual(['never', 'missed', 'slow']);
  });
});

describe('buildWeakQueue', () => {
  const pool = Array.from({ length: 20 }, (_, i) => sc(`s${i}`));

  it('takes 70 % weak points and 30 % random recall', () => {
    const weak = scoreShortcuts([shortcutSession(pool.slice(0, 12).map((s) => attempt(s.id, false, 1000)))]);
    const { queue, weakCount } = buildWeakQueue(pool, weak, 10, seeded());
    expect(queue).toHaveLength(10);
    expect(weakCount).toBe(7);
    expect(new Set(queue.map((s) => s.id)).size).toBe(10);
    expect(queue.filter((s) => Number(s.id.slice(1)) < 12).length).toBeGreaterThanOrEqual(7);
  });

  it('fills with random shortcuts when there are few weak points', () => {
    const weak = scoreShortcuts([shortcutSession([attempt('s3', false, 1000)])]);
    const { queue, weakCount } = buildWeakQueue(pool, weak, 10, seeded());
    expect(weakCount).toBe(1);
    expect(queue).toHaveLength(10);
    expect(queue.map((s) => s.id)).toContain('s3');
  });

  it('falls back to random without history, and ignores weak points outside the pool', () => {
    expect(buildWeakQueue(pool, [], 5, seeded()).weakCount).toBe(0);
    const weak = scoreShortcuts([shortcutSession([attempt('other-ide', false, 1000)])]);
    const r = buildWeakQueue(pool.slice(0, 3), weak, 10, seeded());
    expect(r.weakCount).toBe(0);
    expect(r.queue).toHaveLength(3);
  });
});

describe('snippet weighting', () => {
  const sessions = [typingSession({ '{': 3, ';': 1 }), typingSession({ '{': 1 })];

  it('weighs characters by their share of the mistakes', () => {
    const w = missedCharWeights(sessions);
    expect(w.get('{')).toBeCloseTo(0.8);
    expect(w.get(';')).toBeCloseTo(0.2);
  });

  it('scores the density of missed characters', () => {
    const w = missedCharWeights(sessions);
    expect(missedCharDensity('{{', w)).toBeCloseTo(0.8);
    expect(missedCharDensity('ab', w)).toBe(0);
    expect(missedCharDensity('', w)).toBe(0);
  });

  it('gives every item weight 1 without history, up to 1 + WEAK_BOOST with', () => {
    const items = [snippet('plain', 'echo $a'), snippet('rich', 'if (x) { y; }'), snippet('richer', '{{{')];
    expect(itemWeights(items, new Map())).toEqual([1, 1, 1]);
    const weights = itemWeights(items, missedCharWeights(sessions));
    expect(weights[0]).toBe(1);
    expect(weights[2]).toBe(1 + WEAK_BOOST);
    expect(weights[1]).toBeGreaterThan(1);
    expect(weights[1]).toBeLessThan(weights[2]);
  });

  it('picks proportionally to the weights', () => {
    const random = seeded(7);
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 2000; i++) counts[weightedPick(['a', 'b'] as const, [1, 4], random)!]++;
    expect(counts.b / 2000).toBeGreaterThan(0.7);
    expect(counts.b / 2000).toBeLessThan(0.9);
    expect(weightedPick([], [], random)).toBeNull();
    expect(weightedPick(['x'], [0], random)).toBe('x');
  });
});
