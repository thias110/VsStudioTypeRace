import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STATS_FILTER,
  byLanguage,
  familyResults,
  filterSessions,
  hasTypingLog,
  isExamSession,
  isMultiSession,
  multiLabel,
  masteryByCategory,
  movingAveragePoints,
  periodStart,
  sanitizeStatsFilter,
  scopeSources,
  shortcutTimePoints,
  typingFamily,
  typingPoints,
  missedSymbols,
  mostMissedShortcuts,
  movingAverage,
  perShortcut,
  shortcutOverview,
  slowestShortcuts,
  slowTransitions,
  typingOverview,
} from '../src/stats/aggregate.ts';
import type { StatsFilter } from '../src/stats/aggregate.ts';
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

describe('statistics filters', () => {
  const at = (date: string, language: TypingSessionResult['language'], wpm = 40) => ({ ...typing(language, wpm), id: `${language}-${date}`, date });
  const sc = (date: string, ide: 'vscode' | 'visualstudio') => ({ ...shortcuts([['a', true, 1000]]), id: `s-${date}-${ide}`, date, ide });
  const sessions = [
    at('2026-11-24T08:00:00Z', 'php'),
    at('2026-11-20T08:00:00Z', 'git'),
    at('2026-11-10T08:00:00Z', 'sql'),
    sc('2026-11-23T08:00:00Z', 'vscode'),
    sc('2026-10-01T08:00:00Z', 'visualstudio'),
  ];
  const ids = (f: Partial<StatsFilter>) => filterSessions(sessions, { ...DEFAULT_STATS_FILTER, ...f }, '2026-11-24', 0).map((s) => s.id);

  it('keeps everything by default', () => {
    expect(ids({})).toHaveLength(5);
  });

  it('filters by kind, never mixing snippets and command lines', () => {
    expect(ids({ scope: 'code' })).toEqual(['php-2026-11-24T08:00:00Z', 'sql-2026-11-10T08:00:00Z']);
    expect(ids({ scope: 'commands' })).toEqual(['git-2026-11-20T08:00:00Z']);
    expect(ids({ scope: 'shortcuts' })).toHaveLength(2);
  });

  it('filters by language, module or IDE', () => {
    expect(ids({ scope: 'code', source: 'sql' })).toEqual(['sql-2026-11-10T08:00:00Z']);
    expect(ids({ scope: 'shortcuts', source: 'visualstudio' })).toEqual(['s-2026-10-01T08:00:00Z-visualstudio']);
  });

  it('filters by the last 7 or 30 local days, today included', () => {
    expect(periodStart('7', '2026-11-24')).toBe('2026-11-18');
    expect(periodStart('all', '2026-11-24')).toBeNull();
    expect(ids({ period: '7' })).toHaveLength(3);
    expect(ids({ period: '30' })).toHaveLength(4);
    // 23:30 UTC on the 17th is the 18th in Geneva: inside the 7 days there only.
    const edge = [at('2026-11-17T23:30:00Z', 'php')];
    expect(filterSessions(edge, { ...DEFAULT_STATS_FILTER, period: '7' }, '2026-11-24', 0)).toHaveLength(0);
    expect(filterSessions(edge, { ...DEFAULT_STATS_FILTER, period: '7' }, '2026-11-24', -60)).toHaveLength(1);
  });

  it('leaves exam runs out unless asked (they would weigh on the averages)', () => {
    const plain = typing('php', 40);
    const exam = { ...typing('php', 90), id: 'exam-run', examId: 'exam-1' };
    const sc = { ...shortcuts([['a', true, 500]]), id: 'exam-sc', examId: 'exam-2' };
    expect(filterSessions([plain, exam, sc], DEFAULT_STATS_FILTER, '2026-11-24', 0).map((s) => s.id)).toEqual([plain.id]);
    expect(filterSessions([plain, exam, sc], { ...DEFAULT_STATS_FILTER, exams: true }, '2026-11-24', 0)).toHaveLength(3);
    expect(isExamSession(exam)).toBe(true);
    expect(isExamSession(plain)).toBe(false);
  });

  it('leaves multiplayer races out unless asked, and labels them', () => {
    const plain = typing('php', 40);
    const race = { ...typing('php', 95), id: 'race-run', multi: { raceId: 'race-1', rank: 2, players: 4 } };
    expect(filterSessions([plain, race], DEFAULT_STATS_FILTER, '2026-11-24', 0).map((s) => s.id)).toEqual([plain.id]);
    expect(filterSessions([plain, race], { ...DEFAULT_STATS_FILTER, multi: true }, '2026-11-24', 0)).toHaveLength(2);
    expect(isMultiSession(race)).toBe(true);
    expect(isMultiSession(plain)).toBe(false);
    expect(multiLabel(race.multi)).toBe('course multi, 2e sur 4');
    expect(multiLabel({ rank: 1, players: 2 })).toBe('course multi, 1er sur 2');
    expect(multiLabel({ rank: null, players: 3 })).toBe('course multi, 3 joueurs');
  });

  it('repairs an inconsistent filter', () => {
    expect(sanitizeStatsFilter({ scope: 'code', source: 'vscode', period: '7' })).toEqual({ scope: 'code', source: 'all', period: '7', exams: false, multi: false });
    expect(sanitizeStatsFilter({ multi: true }).multi).toBe(true);
    expect(sanitizeStatsFilter({ exams: true }).exams).toBe(true);
    expect(sanitizeStatsFilter({ exams: 'yes' as unknown as boolean }).exams).toBe(false);
    expect(sanitizeStatsFilter({ scope: 'x' as StatsFilter['scope'], period: '3' as StatsFilter['period'] })).toEqual(DEFAULT_STATS_FILTER);
    expect(sanitizeStatsFilter(undefined)).toEqual(DEFAULT_STATS_FILTER);
    expect(scopeSources('commands')).toEqual(['git', 'bash', 'powershell']);
  });

  it('tells snippets from command lines', () => {
    expect(typingFamily('php')).toBe('code');
    expect(typingFamily('powershell')).toBe('commands');
    expect(typingFamily('removed-language')).toBeNull();
    const rs = [at('2026-11-24T08:00:00Z', 'php', 50), at('2026-11-24T09:00:00Z', 'git', 20)];
    expect(familyResults(rs, 'code').map((r) => r.wpm)).toEqual([50]);
  });
});

describe('time series', () => {
  it('places typing sessions on the time axis, oldest first, accuracy in %', () => {
    const rs = [
      { ...typing('php', 60), date: '2026-11-24T10:00:00Z' },
      { ...typing('php', 40), date: '2026-11-22T10:00:00Z' },
      { ...typing('php', 50), date: 'not a date' },
    ];
    expect(typingPoints(rs, 'wpm')).toEqual([
      { t: Date.parse('2026-11-22T10:00:00Z'), v: 40, label: '' },
      { t: Date.parse('2026-11-24T10:00:00Z'), v: 60, label: '' },
    ]);
    expect(typingPoints(rs, 'accuracy').map((p) => p.v)).toEqual([90, 90]);
  });

  it('averages the right answers of each shortcut session, in seconds', () => {
    const s = { ...shortcuts([['a', true, 1000], ['b', true, 3000], ['c', false, 9000]]), date: '2026-11-24T10:00:00Z' };
    const none = { ...shortcuts([['a', false, 1000]]), date: '2026-11-23T10:00:00Z' };
    expect(shortcutTimePoints([s, none], () => 'x')).toEqual([{ t: Date.parse(s.date), v: 2, label: 'x' }]);
  });

  it('smooths the points without moving them', () => {
    const pts = [{ t: 1, v: 10 }, { t: 2, v: 20 }, { t: 3, v: 30 }];
    expect(movingAveragePoints(pts, 2).map((p) => [p.t, p.v])).toEqual([[1, 10], [2, 15], [3, 25]]);
  });
});

describe('masteryByCategory', () => {
  it('scores each category from the Leitner boxes, unseen counting as 0', () => {
    const list = [
      { id: 'a', category: 'édition' },
      { id: 'b', category: 'édition' },
      { id: 'c', category: 'navigation' },
      { id: 'd', category: 'navigation' },
    ];
    const card = (box: 1 | 2 | 3 | 4 | 5) => ({ box, due: '2026-11-24', firstSeen: '2026-11-01', lastSeen: '2026-11-01', reviews: 1, lapses: 0 });
    const srs = { version: 1 as const, cards: { 'shortcut:a': card(5), 'shortcut:b': card(4), 'shortcut:c': card(1) } };
    expect(masteryByCategory(list, srs, ['édition', 'navigation', 'fichiers/fenêtres'])).toEqual([
      { category: 'édition', total: 2, seen: 2, mastered: 2, score: (1 + 0.75) / 2 },
      { category: 'navigation', total: 2, seen: 1, mastered: 0, score: 0 },
    ]);
  });
});

describe('slow transitions', () => {
  const withLog = (bigrams: TypingSessionResult['slowBigrams']): TypingSessionResult => ({ ...typing('php', 50), slowBigrams: bigrams });

  it('adds up the bigrams of every session and sorts by average time', () => {
    const rows = slowTransitions([
      withLog({ '->': { totalMs: 1200, count: 3 }, ab: { totalMs: 300, count: 3 } }),
      withLog({ '->': { totalMs: 400, count: 1 }, ' {': { totalMs: 2000, count: 4 } }),
    ]);
    expect(rows).toEqual([
      { bigram: ' {', averageMs: 500, count: 4 },
      { bigram: '->', averageMs: 400, count: 4 },
      { bigram: 'ab', averageMs: 100, count: 3 },
    ]);
  });

  it('leaves out rare bigrams and respects the limit', () => {
    const rows = slowTransitions([withLog({ '::': { totalMs: 5000, count: 2 }, '=>': { totalMs: 900, count: 3 }, ab: { totalMs: 30, count: 3 } })], 1);
    expect(rows).toEqual([{ bigram: '=>', averageMs: 300, count: 3 }]);
  });

  it('works with older sessions that have no typing log', () => {
    const old = typing('php', 40);
    expect(slowTransitions([old])).toEqual([]);
    expect(hasTypingLog([old])).toBe(false);
    expect(hasTypingLog([old, withLog({})])).toBe(true);
  });
});
