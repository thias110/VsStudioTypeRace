import { describe, expect, it } from 'vitest';
import {
  byLanguage,
  missedSymbols,
  mostMissedShortcuts,
  movingAverage,
  perShortcut,
  shortcutOverview,
  slowestShortcuts,
  typingOverview,
} from '../src/stats/aggregate.ts';
import type { ShortcutSessionResult, TypingSessionResult } from '../src/storage/repository.ts';

function typing(language: TypingSessionResult['language'], wpm: number, errors: Record<string, number> = {}): TypingSessionResult {
  return {
    kind: 'typing', id: `${language}-${wpm}`, date: '2026-11-22T10:00:00Z', itemId: 'x', language,
    chars: 100, durationMs: 60_000, wpm, accuracy: 0.9, totalKeystrokes: 100, correctKeystrokes: 90, errorsByChar: errors,
  };
}

function shortcuts(attempts: [string, boolean, number][]): ShortcutSessionResult {
  return {
    kind: 'shortcuts', id: 's', date: '2026-11-22T10:00:00Z', ide: 'vscode', mode: 'real',
    attempts: attempts.map(([shortcutId, correct, timeMs]) => ({ shortcutId, correct, timeMs, mode: 'real', answer: '' })),
  };
}

describe('typing aggregates', () => {
  const results = [typing('php', 40, { '{': 2, ';': 1 }), typing('php', 60, { '{': 1 }), typing('sql', 50, { ',': 4 })];

  it('summarizes speed and accuracy', () => {
    expect(typingOverview(results, 2)).toEqual({ sessions: 3, averageWpmRecent: 55, bestWpm: 60, averageAccuracy: 0.9 });
  });

  it('ranks the most missed symbols', () => {
    expect(missedSymbols(results)).toEqual([
      { key: ',', count: 4 },
      { key: '{', count: 3 },
      { key: ';', count: 1 },
    ]);
  });

  it('groups by language', () => {
    const rows = byLanguage(results);
    expect(rows[0]).toMatchObject({ language: 'php', sessions: 2, averageWpm: 50, bestWpm: 60 });
    expect(rows[1]).toMatchObject({ language: 'sql', sessions: 1 });
  });
});

describe('shortcut aggregates', () => {
  const results = [
    shortcuts([['a', true, 1000], ['b', false, 5000], ['c', true, 3000]]),
    shortcuts([['a', true, 2000], ['b', false, 4000], ['b', true, 6000]]),
  ];
  const rows = perShortcut(results);

  it('counts attempts, misses and average time of correct answers', () => {
    expect(rows.find((r) => r.shortcutId === 'a')).toEqual({ shortcutId: 'a', attempts: 2, misses: 0, averageCorrectMs: 1500 });
    expect(rows.find((r) => r.shortcutId === 'b')).toEqual({ shortcutId: 'b', attempts: 3, misses: 2, averageCorrectMs: 6000 });
  });

  it('lists the most missed and the slowest shortcuts', () => {
    expect(mostMissedShortcuts(rows).map((r) => r.shortcutId)).toEqual(['b']);
    expect(slowestShortcuts(rows).map((r) => r.shortcutId)).toEqual(['b', 'c', 'a']);
  });

  it('summarizes all sessions', () => {
    expect(shortcutOverview(results)).toEqual({ sessions: 2, attempts: 6, successRate: 4 / 6, averageCorrectMs: 3000 });
  });
});

describe('movingAverage', () => {
  it('averages over a sliding window', () => {
    expect(movingAverage([10, 20, 30, 40], 2)).toEqual([10, 15, 25, 35]);
  });
});
