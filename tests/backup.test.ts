import { describe, expect, it } from 'vitest';
import { BACKUP_VERSION, backupFileName, buildBackup, mergeSessions, parseBackup } from '../src/storage/backup.ts';
import { createLocalRepository } from '../src/storage/repository.ts';
import type { QuizResult, SessionResult, ShortcutSessionResult, TypingSessionResult } from '../src/storage/repository.ts';
import { MemoryStorage, QuotaStorage } from './storage-stubs.ts';

const typing = (id: string, date: string): TypingSessionResult => ({
  kind: 'typing', id, date, itemId: 'php-x', language: 'php',
  chars: 10, durationMs: 1000, wpm: 120, accuracy: 1, totalKeystrokes: 10, correctKeystrokes: 10, errorsByChar: { ';': 1 },
});

const shortcuts = (id: string, date: string): ShortcutSessionResult => ({
  kind: 'shortcuts', id, date, ide: 'vscode', mode: 'real',
  attempts: [{ shortcutId: 'vscode-x', mode: 'real', correct: true, timeMs: 900, answer: 'Ctrl+X' }],
});

const ids = (list: readonly SessionResult[]) => list.map((s) => s.id);

describe('buildBackup / parseBackup', () => {
  it('round-trips an export', () => {
    const backup = buildBackup([typing('a', '2026-11-20T10:00:00Z'), shortcuts('b', '2026-11-21T10:00:00Z')], new Date('2026-11-24T08:00:00Z'), 'dark');
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.exportedAt).toBe('2026-11-24T08:00:00.000Z');
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed).toEqual({ ok: true, backup });
  });

  it('names the file after the export day', () => {
    expect(backupFileName(new Date('2026-11-24T08:00:00Z'))).toBe('vstr-historique-2026-11-24.json');
  });

  it('rejects a corrupted file with a clear message', () => {
    const r = parseBackup('{"version": 1, "sessions": [');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/pas du JSON/);
  });

  it('rejects JSON that is not a backup', () => {
    for (const text of ['42', '"x"', 'null', '{"foo": 1}', '{"version": 1, "sessions": "x"}']) {
      const r = parseBackup(text);
      expect(r.ok, text).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/Fichier invalide/);
    }
  });

  it('rejects an unknown version', () => {
    const r = parseBackup(JSON.stringify({ version: 2, exportedAt: '', sessions: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Version de sauvegarde inconnue \(2\)/);
  });

  it('rejects the whole file when one session is malformed', () => {
    const broken = { ...typing('b', '2026-11-21T10:00:00Z'), wpm: 'vite' };
    const r = parseBackup(JSON.stringify({ version: 1, exportedAt: '', sessions: [typing('a', '2026-11-20T10:00:00Z'), broken] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/1 session sur 2/);
  });

  it('accepts the old format: the bare array stored in vstr:sessions:v1', () => {
    // Sessions saved before tutorials existed have no tutorialId: still valid.
    const r = parseBackup(JSON.stringify([typing('a', '2026-11-20T10:00:00Z'), shortcuts('b', '2026-11-21T10:00:00Z')]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(ids(r.backup.sessions)).toEqual(['a', 'b']);
  });

  it('rejects an old session missing a field the statistics need', () => {
    const { errorsByChar: _drop, ...old } = typing('a', '2026-11-20T10:00:00Z');
    void _drop;
    expect(parseBackup(JSON.stringify([old])).ok).toBe(false);
  });

  it('ignores an unknown theme value', () => {
    const r = parseBackup(JSON.stringify({ version: 1, exportedAt: 'x', sessions: [], theme: 'rose' }));
    expect(r.ok && r.backup.theme).toBe(undefined);
  });
});

describe('mergeSessions', () => {
  const existing = [typing('a', '2026-11-20T10:00:00Z'), typing('c', '2026-11-22T10:00:00Z')];

  it('merges by id, keeps the existing copy of a duplicate, sorts by date', () => {
    const incoming = [{ ...typing('a', '2026-11-20T10:00:00Z'), wpm: 1 }, shortcuts('b', '2026-11-21T10:00:00Z')];
    const r = mergeSessions(existing, incoming, 'merge');
    expect(ids(r.sessions)).toEqual(['a', 'b', 'c']);
    expect(r.added).toBe(1);
    expect(r.duplicates).toBe(1);
    expect((r.sessions[0] as TypingSessionResult).wpm).toBe(120);
  });

  it('importing the same file twice adds nothing the second time', () => {
    const once = mergeSessions(existing, [shortcuts('b', '2026-11-21T10:00:00Z')], 'merge');
    const twice = mergeSessions(once.sessions, [shortcuts('b', '2026-11-21T10:00:00Z')], 'merge');
    expect(twice.added).toBe(0);
    expect(twice.duplicates).toBe(1);
    expect(ids(twice.sessions)).toEqual(['a', 'b', 'c']);
  });

  it('replace keeps only the file, each id once', () => {
    const r = mergeSessions(existing, [shortcuts('b', '2026-11-21T10:00:00Z'), shortcuts('b', '2026-11-21T10:00:00Z')], 'replace');
    expect(ids(r.sessions)).toEqual(['b']);
    expect(r.added).toBe(1);
    expect(r.duplicates).toBe(1);
  });
});

describe('repository export / import', () => {
  it('exports the history and imports it into another browser', async () => {
    const source = createLocalRepository(new MemoryStorage());
    await source.saveSession(typing('a', '2026-11-20T10:00:00Z'));
    await source.saveSession(shortcuts('b', '2026-11-21T10:00:00Z'));
    const file = JSON.stringify(await source.exportSessions());

    const target = createLocalRepository(new MemoryStorage());
    await target.saveSession(typing('z', '2026-11-23T10:00:00Z'));
    const parsed = parseBackup(file);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(await target.importSessions(parsed.backup, 'merge')).toEqual({ ok: true, added: 2, duplicates: 0, total: 3, quizAdded: 0 });
    expect(ids(await target.listSessions())).toEqual(['a', 'b', 'z']);
    expect(await target.importSessions(parsed.backup, 'replace')).toEqual({ ok: true, added: 2, duplicates: 0, total: 2, quizAdded: 0 });
    expect(ids(await target.listSessions())).toEqual(['a', 'b']);
  });

  it('leaves the history untouched when the storage is full', async () => {
    const storage = new QuotaStorage(600);
    const repo = createLocalRepository(storage);
    await repo.saveSession(typing('a', '2026-11-20T10:00:00Z'));
    const many = Array.from({ length: 20 }, (_, i) => typing(`n${i}`, '2026-11-21T10:00:00Z'));
    const r = await repo.importSessions(buildBackup(many, new Date()), 'replace');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/stockage plein/);
    expect(ids(await repo.listSessions())).toEqual(['a']);
  });

  it('refuses unvalidated sessions', async () => {
    const repo = createLocalRepository(new MemoryStorage());
    await repo.saveSession(typing('a', '2026-11-20T10:00:00Z'));
    const bad = { version: 1, exportedAt: '', sessions: [{ id: 'x' }] } as never;
    expect((await repo.importSessions(bad, 'replace')).ok).toBe(false);
    expect(ids(await repo.listSessions())).toEqual(['a']);
  });
});

describe('quiz results in the backup', () => {
  const quiz = (id: string, date: string, score = 1000): QuizResult => ({ id, date, category: 'php', mode: 'classic', questions: 10, correct: 5, score, bestStreak: 2 });

  it('exports and imports the quiz results with the history', async () => {
    const source = createLocalRepository(new MemoryStorage());
    await source.saveSession(typing('a', '2026-11-20T10:00:00Z'));
    await source.saveQuizResult(quiz('q1', '2026-11-21T10:00:00Z'));
    const parsed = parseBackup(JSON.stringify(await source.exportSessions()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.quiz).toHaveLength(1);
    const target = createLocalRepository(new MemoryStorage());
    await target.saveQuizResult(quiz('q0', '2026-11-19T10:00:00Z'));
    expect(await target.importSessions(parsed.backup, 'merge')).toMatchObject({ ok: true, added: 1, quizAdded: 1 });
    expect((await target.listQuizResults()).map((q) => q.id)).toEqual(['q0', 'q1']);
    expect(await target.importSessions(parsed.backup, 'merge')).toMatchObject({ ok: true, added: 0, quizAdded: 0 });
  });

  it('keeps the quiz results when the file has none, and an export without quiz has no field', async () => {
    const target = createLocalRepository(new MemoryStorage());
    await target.saveQuizResult(quiz('q0', '2026-11-19T10:00:00Z'));
    const old = buildBackup([typing('a', '2026-11-20T10:00:00Z')], new Date('2026-11-24T10:00:00Z'));
    expect('quiz' in old).toBe(false);
    expect(await target.importSessions(old, 'replace')).toMatchObject({ ok: true, quizAdded: 0 });
    expect(await target.listQuizResults()).toHaveLength(1);
  });

  it('rejects malformed quiz results', () => {
    const bad = { version: BACKUP_VERSION, exportedAt: '', sessions: [], quiz: [{ id: 'x' }] };
    expect(parseBackup(JSON.stringify(bad)).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...bad, quiz: 'x' })).ok).toBe(false);
  });
});
