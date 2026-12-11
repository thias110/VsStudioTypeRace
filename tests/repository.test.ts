import { describe, expect, it } from 'vitest';
import { missedSymbols, shortcutOverview, shortcutResults, typingOverview, typingResults } from '../src/stats/aggregate.ts';
import { MAX_QUIZ_RESULTS, createLocalRepository, isQuizResult, isSessionResult, sanitizePreferences } from '../src/storage/repository.ts';
import type { QuizResult, TypingSessionResult } from '../src/storage/repository.ts';
import { MemoryStorage, QuotaStorage } from './storage-stubs.ts';

/** Storage blocked by the browser (cookies disabled, some private modes). */
class BlockedStorage extends MemoryStorage {
  getItem(): string | null {
    throw new DOMException('blocked', 'SecurityError');
  }
  setItem() {
    throw new DOMException('blocked', 'SecurityError');
  }
}

const result: TypingSessionResult = {
  kind: 'typing', id: '1', date: '2026-11-22T10:00:00Z', itemId: 'php-x', language: 'php',
  chars: 10, durationMs: 1000, wpm: 120, accuracy: 1, totalKeystrokes: 10, correctKeystrokes: 10, errorsByChar: {},
};

describe('local repository', () => {
  it('saves sessions and reads them back in order, across instances (page reload)', async () => {
    const storage = new MemoryStorage();
    await createLocalRepository(storage).saveSession(result);
    await createLocalRepository(storage).saveSession({ ...result, id: '2' });
    const sessions = await createLocalRepository(storage).listSessions();
    expect(sessions.map((s) => s.id)).toEqual(['1', '2']);
  });

  it('reports a successful save', async () => {
    expect(await createLocalRepository(new MemoryStorage()).saveSession(result)).toBe(true);
  });

  it('purges the oldest sessions and retries once when the storage is full', async () => {
    const old = Array.from({ length: 6 }, (_, i) => ({ ...result, id: `old${i}` }));
    // Full: the 6 old sessions fit, one more does not.
    const quota = new QuotaStorage(JSON.stringify(old).length);
    quota.setItem('vstr:sessions:v1', JSON.stringify(old));
    const repo = createLocalRepository(quota);
    expect(await repo.saveSession({ ...result, id: 'new' })).toBe(true);
    const ids = (await repo.listSessions()).map((s) => s.id);
    expect(ids.at(-1)).toBe('new');
    expect(ids).not.toContain('old0');
    expect(ids).toContain('old5');
  });

  it('reports the failure without throwing when even the purge does not help', async () => {
    const quota = new QuotaStorage(10);
    const repo = createLocalRepository(quota);
    expect(await repo.saveSession(result)).toBe(false);
    expect(await repo.listSessions()).toEqual([]);
  });

  it('reports the failure without throwing when the storage is blocked', async () => {
    const repo = createLocalRepository(new BlockedStorage());
    expect(await repo.saveSession(result)).toBe(false);
    expect(await repo.listSessions()).toEqual([]);
  });

  it('clears sessions', async () => {
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    await repo.saveSession(result);
    await repo.clearSessions();
    expect(await repo.listSessions()).toEqual([]);
  });

  it('survives corrupted storage', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:sessions:v1', '{not json');
    expect(await createLocalRepository(storage).listSessions()).toEqual([]);
  });

  it('ignores malformed or old-format entries instead of passing them to the statistics', async () => {
    const storage = new MemoryStorage();
    const shortcutRun = {
      kind: 'shortcuts', id: 's1', date: '2026-11-22T11:00:00Z', ide: 'vscode', mode: 'real',
      attempts: [{ shortcutId: 'vscode-x', mode: 'real', correct: true, timeMs: 900, answer: 'Ctrl+X' }],
    };
    const tutorialRun = { ...shortcutRun, id: 's2', mode: 'mixed', tutorialId: 'vscode-01' };
    storage.setItem('vstr:sessions:v1', JSON.stringify([
      result,
      null,
      42,
      'typing',
      [],
      // Old format: no "kind", other field names.
      { id: 'old', wpm: 50, snippet: 'php-x', time: 1000 },
      { ...result, id: 'no-wpm', wpm: undefined },
      { ...result, id: 'text-wpm', wpm: '120' },
      { ...result, id: 'no-errors', errorsByChar: null },
      { ...result, id: 'bad-errors', errorsByChar: { a: 'x' } },
      { ...result, id: 'unknown-kind', kind: 'race' },
      { ...result, id: 3 },
      { ...shortcutRun, id: 'no-attempts', attempts: undefined },
      { ...shortcutRun, id: 'bad-attempt', attempts: [{ shortcutId: 'vscode-x', correct: 'yes', timeMs: 1 }] },
      { ...shortcutRun, id: 'bad-ide', ide: 'eclipse' },
      { ...shortcutRun, id: 'bad-mode', mode: 'speed' },
      { ...tutorialRun, id: 'bad-tutorial', tutorialId: 7 },
      shortcutRun,
      tutorialRun,
    ]));
    const sessions = await createLocalRepository(storage).listSessions();
    expect(sessions.map((s) => s.id)).toEqual(['1', 's1', 's2']);
    // The statistics run on what is left without throwing.
    expect(typingOverview(typingResults(sessions)).bestWpm).toBe(120);
    expect(missedSymbols(typingResults(sessions))).toEqual([]);
    expect(shortcutOverview(shortcutResults(sessions)).attempts).toBe(2);
  });

  it('reads a non-array value as an empty history', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:sessions:v1', JSON.stringify({ sessions: [result] }));
    expect(await createLocalRepository(storage).listSessions()).toEqual([]);
  });

  it('serves the bundled training data', async () => {
    const repo = createLocalRepository(new MemoryStorage());
    expect((await repo.listTypingItems('php')).length).toBeGreaterThanOrEqual(40);
    expect((await repo.listTypingItems('git')).length).toBeGreaterThanOrEqual(15);
    expect((await repo.listShortcuts('visualstudio')).length).toBeGreaterThanOrEqual(40);
  });

  it('keeps the theme across reloads, dark by default', () => {
    const storage = new MemoryStorage();
    expect(createLocalRepository(storage).getTheme()).toBe('dark');
    createLocalRepository(storage).setTheme('light');
    expect(createLocalRepository(storage).getTheme()).toBe('light');
    storage.setItem('vstr:theme:v1', 'neon');
    expect(createLocalRepository(storage).getTheme()).toBe('dark');
  });
});

describe('typing log fields (optional)', () => {
  const pace = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];

  it('accepts older sessions without them and newer sessions with them', async () => {
    expect(isSessionResult(result)).toBe(true);
    const logged = { ...result, id: 'log', slowBigrams: { '->': { totalMs: 420, count: 2 } }, paceCheckpointsMs: pace };
    expect(isSessionResult(logged)).toBe(true);
    const storage = new MemoryStorage();
    await createLocalRepository(storage).saveSession(result);
    await createLocalRepository(storage).saveSession(logged);
    const back = await createLocalRepository(storage).listSessions();
    expect(back).toEqual([result, logged]);
  });

  it('rejects malformed values', () => {
    expect(isSessionResult({ ...result, slowBigrams: { '->': { totalMs: -1, count: 1 } } })).toBe(false);
    expect(isSessionResult({ ...result, slowBigrams: { abc: { totalMs: 1, count: 1 } } })).toBe(false);
    expect(isSessionResult({ ...result, slowBigrams: { ab: { totalMs: 1, count: 0 } } })).toBe(false);
    expect(isSessionResult({ ...result, slowBigrams: [] })).toBe(false);
    expect(isSessionResult({ ...result, paceCheckpointsMs: [1, 2, 3] })).toBe(false);
    expect(isSessionResult({ ...result, paceCheckpointsMs: [...pace.slice(0, 9), 50] })).toBe(false);
  });
});

describe('multiplayer fields (optional, backward compatible)', () => {
  it('accepts a race on a typing session, rejects a malformed one', () => {
    expect(isSessionResult({ ...result, multi: { raceId: 'race-1-abc', rank: 1, players: 3 } })).toBe(true);
    expect(isSessionResult({ ...result, multi: { raceId: 'race-1', rank: null, players: 2 } })).toBe(true);
    expect(isSessionResult({ ...result, multi: { raceId: '', rank: 1, players: 2 } })).toBe(false);
    expect(isSessionResult({ ...result, multi: { raceId: 'r', rank: 3, players: 2 } })).toBe(false);
    expect(isSessionResult({ ...result, multi: { raceId: 'r', rank: 0, players: 2 } })).toBe(false);
    expect(isSessionResult({ ...result, multi: 'yes' })).toBe(false);
    // Older sessions have no such field.
    expect(isSessionResult(result)).toBe(true);
  });

  it('keeps a valid name and room settings only', () => {
    const config = { family: 'commands', source: 'git', schoolOnly: false, difficulty: 'all' };
    expect(sanitizePreferences({ multi: { name: 'Alice', config } })).toEqual({ multi: { name: 'Alice', config } });
    expect(sanitizePreferences({ multi: { name: 'x'.repeat(30), config: { ...config, source: 'php' } } })).toEqual({ multi: {} });
    expect(sanitizePreferences({ stats: { multi: true } })).toEqual({ stats: { multi: true } });
  });
});

describe('exam fields (optional)', () => {
  it('accepts an exam id on typing and shortcut sessions, rejects a wrong type', () => {
    expect(isSessionResult({ ...result, examId: 'exam-abc' })).toBe(true);
    expect(isSessionResult({ ...result, examId: 3 })).toBe(false);
    expect(isSessionResult({ ...result, examId: '' })).toBe(false);
    expect(isSessionResult({ kind: 'shortcuts', id: 's', date: result.date, ide: 'vscode', mode: 'mixed', attempts: [], examId: 'exam-abc' })).toBe(true);
  });

  it('keeps only valid exam settings', () => {
    expect(sanitizePreferences({ exam: { kind: 'code', minutes: 5, source: 'php', schoolOnly: true, ide: 'vscode' } })).toEqual({
      exam: { kind: 'code', minutes: 5, source: 'php', schoolOnly: true, ide: 'vscode' },
    });
    expect(sanitizePreferences({ exam: { kind: 'race', minutes: 4, ide: 'eclipse' } })).toEqual({ exam: {} });
    expect(sanitizePreferences({ stats: { exams: true } })).toEqual({ stats: { exams: true } });
  });
});

describe('quiz results', () => {
  const quiz: QuizResult = { id: 'q1', date: '2026-12-08T10:00:00Z', category: 'php', mode: 'classic', questions: 10, correct: 7, score: 5400, bestStreak: 4 };

  it('lists the bundled categories, languages first', async () => {
    const cats = await createLocalRepository(new MemoryStorage()).listQuizCategories();
    expect(cats.length).toBe(30);
    expect(cats[0].group).toBe('langage');
    expect(cats.at(-1)?.group).toBe('cfpt');
  });

  it('saves results apart from the typing history and clears them alone', async () => {
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    await repo.saveSession(result);
    expect(await repo.saveQuizResult(quiz)).toBe(true);
    expect(await createLocalRepository(storage).listQuizResults()).toEqual([quiz]);
    expect(await repo.listSessions()).toHaveLength(1);
    await repo.clearQuizResults();
    expect(await repo.listQuizResults()).toEqual([]);
    expect(await repo.listSessions()).toHaveLength(1);
  });

  it('keeps only the latest results', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:quiz:v1', JSON.stringify(Array.from({ length: MAX_QUIZ_RESULTS }, (_, i) => ({ ...quiz, id: `q${i}` }))));
    const repo = createLocalRepository(storage);
    await repo.saveQuizResult({ ...quiz, id: 'last' });
    const list = await repo.listQuizResults();
    expect(list).toHaveLength(MAX_QUIZ_RESULTS);
    expect(list.at(-1)?.id).toBe('last');
    expect(list[0].id).toBe('q1');
  });

  it('skips malformed results and survives a blocked or full storage', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:quiz:v1', JSON.stringify([quiz, { ...quiz, mode: 'turbo' }, { ...quiz, correct: 11 }, 'x']));
    expect(await createLocalRepository(storage).listQuizResults()).toEqual([quiz]);
    expect(await createLocalRepository(new BlockedStorage()).listQuizResults()).toEqual([]);
    expect(await createLocalRepository(new BlockedStorage()).saveQuizResult(quiz)).toBe(false);
  });

  it('validates the optional fields', () => {
    expect(isQuizResult({ ...quiz, daily: '2026-12-08' })).toBe(true);
    expect(isQuizResult({ ...quiz, daily: 'hier' })).toBe(false);
    expect(isQuizResult({ ...quiz, multi: { rank: 2, players: 4 } })).toBe(true);
    expect(isQuizResult({ ...quiz, multi: { rank: 5, players: 4 } })).toBe(false);
    expect(isQuizResult({ ...quiz, bestStreak: 11 })).toBe(false);
  });

  it('remembers the quiz settings', () => {
    expect(sanitizePreferences({ quiz: { category: 'mix', mode: 'blitz', count: 15 } })).toEqual({ quiz: { category: 'mix', mode: 'blitz', count: 15 } });
    expect(sanitizePreferences({ quiz: { mode: 'turbo', count: 7 } })).toEqual({ quiz: {} });
  });
});
