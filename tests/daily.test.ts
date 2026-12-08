import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOAL,
  challengeStatus,
  clampGoalValue,
  dailyProgress,
  hashString,
  mulberry32,
  DAILY_QUIZ_QUESTIONS,
  dayStreak,
  pickDailyCommand,
  pickDailyQuiz,
  quizStreak,
  pickDailyShortcuts,
  pickDailySnippet,
  resolveGoal,
  seededRandom,
  streak,
} from '../src/engine/daily.ts';
import { createLocalRepository, isSessionResult, sanitizePreferences } from '../src/storage/repository.ts';
import type { SessionResult, ShortcutSessionResult, TypingSessionResult } from '../src/storage/repository.ts';
import { MemoryStorage } from './storage-stubs.ts';

const D = '2026-11-24';
let n = 0;

function typing(date: string, language: string, itemId = 'x', extra: Partial<TypingSessionResult> = {}): TypingSessionResult {
  return {
    kind: 'typing', id: `t${n++}`, date, itemId, language: language as TypingSessionResult['language'],
    chars: 10, durationMs: 1000, wpm: 40, accuracy: 1, totalKeystrokes: 10, correctKeystrokes: 10, errorsByChar: {}, ...extra,
  };
}

function shortcuts(date: string, ids: [string, boolean][], extra: Partial<ShortcutSessionResult> = {}): ShortcutSessionResult {
  return {
    kind: 'shortcuts', id: `s${n++}`, date, ide: 'vscode', mode: 'real',
    attempts: ids.map(([shortcutId, correct]) => ({ shortcutId, correct, timeMs: 1000, mode: 'real', answer: '' })), ...extra,
  };
}

describe('goal', () => {
  it('uses the defaults: 5 snippets or 20 shortcuts', () => {
    expect(DEFAULT_GOAL).toEqual({ snippets: 5, shortcuts: 20 });
    expect(resolveGoal(undefined)).toEqual(DEFAULT_GOAL);
  });

  it('ignores out-of-bounds or malformed values', () => {
    expect(resolveGoal({ snippets: 0, shortcuts: 500 })).toEqual(DEFAULT_GOAL);
    expect(resolveGoal({ snippets: 2.5, shortcuts: '30' })).toEqual(DEFAULT_GOAL);
    expect(resolveGoal({ snippets: 8, shortcuts: 40 })).toEqual({ snippets: 8, shortcuts: 40 });
  });

  it('clamps what the user types', () => {
    expect(clampGoalValue('snippets', 0)).toBe(1);
    expect(clampGoalValue('snippets', 99)).toBe(50);
    expect(clampGoalValue('shortcuts', 7.6)).toBe(8);
    expect(clampGoalValue('shortcuts', Number.NaN)).toBe(20);
  });
});

describe('dailyProgress', () => {
  const goal = { snippets: 2, shortcuts: 4 };

  it('counts the snippets and shortcut answers of the local day only', () => {
    const sessions: SessionResult[] = [
      typing('2026-11-24T08:00:00Z', 'php'),
      typing('2026-11-24T09:00:00Z', 'git'), // a command line is not a snippet
      typing('2026-11-23T23:30:00Z', 'sql'), // the 23rd in UTC, the 24th in Geneva
      shortcuts('2026-11-24T10:00:00Z', [['a', true], ['b', false]]),
      typing('2026-11-23T10:00:00Z', 'php'), // yesterday
    ];
    expect(dailyProgress(sessions, D, goal, 0)).toEqual({ snippets: 1, shortcuts: 2, ratio: 0.5, reached: false });
    expect(dailyProgress(sessions, D, goal, -60)).toEqual({ snippets: 2, shortcuts: 2, ratio: 1, reached: true });
  });

  it('is reached by either goal', () => {
    const sessions = [shortcuts('2026-11-24T10:00:00Z', [['a', true], ['b', true], ['c', true], ['d', false]])];
    expect(dailyProgress(sessions, D, goal, 0)).toMatchObject({ snippets: 0, shortcuts: 4, reached: true });
  });

  it('is empty on a day without any session', () => {
    expect(dailyProgress([], D, goal, 0)).toEqual({ snippets: 0, shortcuts: 0, ratio: 0, reached: false });
  });
});

describe('streak', () => {
  const at = (day: string, hour = '10:00') => typing(`${day}T${hour}:00Z`, 'php');

  it('counts consecutive days ending today', () => {
    const s = [at('2026-11-22'), at('2026-11-23'), at('2026-11-24'), at('2026-11-24', '11:00')];
    expect(streak(s, D, 0)).toEqual({ current: 3, best: 3, activeToday: true });
  });

  it('keeps a streak ending yesterday running while today is open', () => {
    expect(streak([at('2026-11-22'), at('2026-11-23')], D, 0)).toEqual({ current: 2, best: 2, activeToday: false });
  });

  it('restarts after a day without any session, and remembers the best run', () => {
    const s = [at('2026-11-15'), at('2026-11-16'), at('2026-11-17'), at('2026-11-18'), at('2026-11-21'), at('2026-11-24')];
    expect(streak(s, D, 0)).toEqual({ current: 1, best: 4, activeToday: true });
    expect(streak(s.slice(0, 5), D, 0)).toEqual({ current: 0, best: 4, activeToday: false });
  });

  it('uses the local day, across the end of a month', () => {
    // 23:30 UTC on the 30th is 00:30 on 1 December in Geneva.
    const s = [at('2026-11-29', '12:00'), at('2026-11-30', '23:30')];
    expect(streak(s, '2026-12-01', 0)).toMatchObject({ current: 2, activeToday: false });
    expect(streak(s, '2026-12-01', -60)).toEqual({ current: 1, best: 1, activeToday: true });
  });

  it('is zero without any session', () => {
    expect(streak([], D, 0)).toEqual({ current: 0, best: 0, activeToday: false });
  });

  it('ignores sessions dated after today (other clock)', () => {
    expect(streak([at('2026-11-25')], D, 0)).toEqual({ current: 0, best: 0, activeToday: false });
  });
});

describe('seeded draw', () => {
  it('is deterministic and spread over [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = Array.from({ length: 1000 }, () => a());
    expect(values.slice(0, 5)).toEqual(Array.from({ length: 5 }, () => b()));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(hashString('2026-11-24')).toBe(hashString('2026-11-24'));
    expect(hashString('2026-11-24')).not.toBe(hashString('2026-11-25'));
    expect(seededRandom(D, 'x')()).not.toBe(seededRandom(D, 'y')());
  });

  const snippets = Array.from({ length: 30 }, (_, i) => ({ id: `s${String(i).padStart(2, '0')}`, difficulty: (i % 3) + 1 }));
  const commands = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}` }));
  const keys = Array.from({ length: 50 }, (_, i) => ({ id: `k${i}` }));

  it('picks the same challenge for the same day, whatever the catalogue order', () => {
    expect(pickDailySnippet(D, snippets)).toEqual(pickDailySnippet(D, [...snippets].reverse()));
    expect(pickDailyCommand(D, commands)).toEqual(pickDailyCommand(D, [...commands].reverse()));
    expect(pickDailyShortcuts(D, keys, 'vscode')).toEqual(pickDailyShortcuts(D, [...keys].reverse(), 'vscode'));
  });

  it('changes from one day to the next', () => {
    const days = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28'];
    expect(new Set(days.map((d) => pickDailyShortcuts(d, keys, 'vscode').map((k) => k.id).join())).size).toBe(days.length);
    expect(new Set(days.map((d) => pickDailySnippet(d, snippets)?.id)).size).toBeGreaterThan(1);
  });

  it('draws 5 distinct shortcuts, a short or medium snippet, and copes with small or empty lists', () => {
    const picked = pickDailyShortcuts(D, keys, 'vscode');
    expect(new Set(picked.map((k) => k.id)).size).toBe(5);
    for (const d of ['2026-01-01', '2026-06-15', D]) expect(pickDailySnippet(d, snippets)!.difficulty).toBeLessThanOrEqual(2);
    expect(pickDailySnippet(D, [{ id: 'long', difficulty: 3 }])?.id).toBe('long');
    expect(pickDailyShortcuts(D, keys.slice(0, 2), 'vscode')).toHaveLength(2);
    expect(pickDailyCommand(D, [])).toBeNull();
  });
});

describe('challengeStatus', () => {
  const challenge = { snippetId: 'php-a', commandId: 'git-b', shortcutIds: ['k1', 'k2'] };

  it('is not done on a day without any session', () => {
    expect(challengeStatus(D, challenge, [], 0)).toEqual({ snippet: false, command: false, shortcuts: false, done: false });
  });

  it('deduces each part from the sessions of the day', () => {
    const sessions: SessionResult[] = [
      typing('2026-11-24T08:00:00Z', 'php', 'php-a'),
      typing('2026-11-23T08:00:00Z', 'git', 'git-b'), // yesterday: does not count
      shortcuts('2026-11-24T09:00:00Z', [['k1', true], ['k2', false]]),
      shortcuts('2026-11-24T09:30:00Z', [['k2', true]]),
    ];
    expect(challengeStatus(D, challenge, sessions, 0)).toEqual({ snippet: true, command: false, shortcuts: true, done: false });
  });

  it('counts a finished daily shortcut session even with mistakes', () => {
    const sessions = [shortcuts('2026-11-24T09:00:00Z', [['k1', false], ['k2', false]], { dailyKey: D })];
    expect(challengeStatus(D, challenge, sessions, 0).shortcuts).toBe(true);
    // A daily session of another day does not.
    expect(challengeStatus('2026-11-25', challenge, sessions, 0).shortcuts).toBe(false);
  });

  it('is done when every part is', () => {
    const sessions: SessionResult[] = [
      typing('2026-11-24T08:00:00Z', 'php', 'php-a'),
      typing('2026-11-24T08:10:00Z', 'git', 'git-b'),
      shortcuts('2026-11-24T09:00:00Z', [['k1', true]], { dailyKey: D }),
    ];
    expect(challengeStatus(D, challenge, sessions, 0).done).toBe(true);
  });
});

describe('storage of the daily fields', () => {
  it('accepts a valid dailyKey and rejects a malformed one', () => {
    expect(isSessionResult(typing('2026-11-24T08:00:00Z', 'php', 'x', { dailyKey: D }))).toBe(true);
    expect(isSessionResult(typing('2026-11-24T08:00:00Z', 'php', 'x', { dailyKey: '24.11.2026' }))).toBe(false);
    expect(isSessionResult(shortcuts('2026-11-24T08:00:00Z', [], { dailyKey: D }))).toBe(true);
  });

  it('keeps the goal in the preferences, within bounds', async () => {
    expect(sanitizePreferences({ daily: { snippets: 3, shortcuts: 1000 } })).toEqual({ daily: { snippets: 3 } });
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    repo.setPreferences({ code: { source: 'php' } });
    repo.setPreferences({ daily: { snippets: 8, shortcuts: 30 } });
    expect(createLocalRepository(storage).getPreferences()).toEqual({ code: { source: 'php' }, daily: { snippets: 8, shortcuts: 30 } });
  });
});

describe('first-visit banner preference', () => {
  it('keeps only a boolean dismissed flag', () => {
    expect(sanitizePreferences({ onboarding: { dismissed: true, extra: 1 } })).toEqual({ onboarding: { dismissed: true } });
    expect(sanitizePreferences({ onboarding: { dismissed: 'yes' } })).toEqual({ onboarding: {} });
    expect(sanitizePreferences({ onboarding: 'x' })).toEqual({});
  });

  it('survives a reload and the other sections', () => {
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    repo.setPreferences({ onboarding: { dismissed: true } });
    repo.setPreferences({ daily: { snippets: 3 } });
    expect(createLocalRepository(storage).getPreferences()).toEqual({ onboarding: { dismissed: true }, daily: { snippets: 3 } });
  });
});

describe('quiz of the day', () => {
  const cat = (id: string, n: number) => ({ id, questions: Array.from({ length: n }, (_, i) => ({ id: `quiz-${id}-${i}` })) });
  const cats = [cat('php', 25), cat('sql', 20), cat('tiny', 5)];

  it('is the same for the same day, whatever the order of the catalogue', () => {
    const a = pickDailyQuiz(D, cats);
    const b = pickDailyQuiz(D, [...cats].reverse());
    expect(a?.category.id).toBe(b?.category.id);
    expect(a?.questions.map((q) => q.id)).toEqual(b?.questions.map((q) => q.id));
    expect(a?.questions).toHaveLength(DAILY_QUIZ_QUESTIONS);
    expect(new Set(a?.questions.map((q) => q.id)).size).toBe(DAILY_QUIZ_QUESTIONS);
    expect(a?.category.id).not.toBe('tiny');
  });

  it('changes from day to day and needs a big enough category', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
    const picks = new Set(days.map((d) => pickDailyQuiz(d, cats)?.questions.map((q) => q.id).join()));
    expect(picks.size).toBeGreaterThan(1);
    expect(pickDailyQuiz(D, [cat('tiny', 5)])).toBeNull();
  });

  it('counts the streak of days played', () => {
    const r = quizStreak([{ daily: '2026-11-22' }, { daily: '2026-11-23' }, {}, { daily: '2026-11-23' }], '2026-11-24');
    expect(r).toEqual({ current: 2, best: 2, activeToday: false });
    expect(dayStreak(['2026-11-24', '2026-11-25'], '2026-11-24')).toEqual({ current: 1, best: 1, activeToday: true });
  });
});
