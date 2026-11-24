import { describe, expect, it } from 'vitest';
import type { Shortcut, Snippet } from '../src/data/schema.ts';
import {
  DEFAULT_TYPING_FILTER,
  filterShortcutsByDifficulty,
  filterTypingItems,
  normalizeSearch,
  tagCounts,
} from '../src/engine/filters.ts';
import { bestRuns } from '../src/stats/aggregate.ts';
import { createLocalRepository, sanitizePreferences } from '../src/storage/repository.ts';
import type { TypingSessionResult } from '../src/storage/repository.ts';
import { MemoryStorage } from './storage-stubs.ts';

const snippet = (id: string, title: string, difficulty: 1 | 2 | 3, tags: string[]): Snippet => ({
  id, language: 'php', title, difficulty, tags, code: 'x',
});

const items = [
  snippet('a', 'Créer une route Slim', 1, ['ecole', 'slim']),
  snippet('b', 'Modele Active Record', 2, ['ecole', 'activerecord', 'pdo']),
  snippet('c', 'Requete PDO preparee', 2, ['pdo']),
  snippet('d', 'Middleware JWT', 3, ['slim', 'jwt']),
];

const ids = (list: readonly { id: string }[]) => list.map((i) => i.id);

describe('filterTypingItems', () => {
  it('keeps school style only when asked and available', () => {
    expect(ids(filterTypingItems(items, DEFAULT_TYPING_FILTER))).toEqual(['a', 'b']);
    expect(ids(filterTypingItems(items, { ...DEFAULT_TYPING_FILTER, schoolOnly: false }))).toEqual(['a', 'b', 'c', 'd']);
    // A language without school snippets ignores the checkbox.
    expect(ids(filterTypingItems(items.slice(2), DEFAULT_TYPING_FILTER))).toEqual(['c', 'd']);
  });

  it('combines difficulty, tag and title search', () => {
    const all = { ...DEFAULT_TYPING_FILTER, schoolOnly: false };
    expect(ids(filterTypingItems(items, { ...all, difficulty: '2' }))).toEqual(['b', 'c']);
    expect(ids(filterTypingItems(items, { ...all, tag: 'pdo' }))).toEqual(['b', 'c']);
    expect(ids(filterTypingItems(items, { ...all, tag: 'pdo', difficulty: '2', query: 'requete' }))).toEqual(['c']);
    expect(ids(filterTypingItems(items, { ...all, tag: 'jwt', difficulty: '1' }))).toEqual([]);
  });

  it('searches without case or accents, every word', () => {
    expect(ids(filterTypingItems(items, { ...DEFAULT_TYPING_FILTER, schoolOnly: false, query: 'creer SLIM' }))).toEqual(['a']);
    expect(ids(filterTypingItems(items, { ...DEFAULT_TYPING_FILTER, schoolOnly: false, query: '  ' }))).toHaveLength(4);
    expect(normalizeSearch(' Requête Préparée ')).toBe('requete preparee');
  });
});

describe('tagCounts', () => {
  it('counts tags, most used first, without the school tag', () => {
    expect(tagCounts(items)).toEqual([
      { tag: 'pdo', count: 2 },
      { tag: 'slim', count: 2 },
      { tag: 'activerecord', count: 1 },
      { tag: 'jwt', count: 1 },
    ]);
  });
});

describe('filterShortcutsByDifficulty', () => {
  it('keeps the asked difficulty', () => {
    const sc = [1, 2, 3, 1].map((d, i) => ({ id: `s${i}`, difficulty: d }) as unknown as Shortcut);
    expect(ids(filterShortcutsByDifficulty(sc, '1'))).toEqual(['s0', 's3']);
    expect(filterShortcutsByDifficulty(sc, 'all')).toHaveLength(4);
  });
});

describe('bestRuns', () => {
  const run = (id: string, itemId: string, wpm: number): TypingSessionResult => ({
    kind: 'typing', id, date: '2026-11-20T10:00:00Z', itemId, language: 'php',
    chars: 10, durationMs: 1000, wpm, accuracy: 1, totalKeystrokes: 10, correctKeystrokes: 10, errorsByChar: {},
  });

  it('keeps the fastest run of each item, fastest first', () => {
    const r = bestRuns([run('1', 'a', 40), run('2', 'b', 70), run('3', 'a', 55), run('4', 'c', 20)], 2);
    expect(ids(r)).toEqual(['2', '3']);
  });
});

describe('preferences', () => {
  it('are empty by default and remembered across instances', () => {
    const storage = new MemoryStorage();
    expect(createLocalRepository(storage).getPreferences()).toEqual({});
    createLocalRepository(storage).setPreferences({ code: { source: 'php', difficulty: '2', tag: 'pdo', query: 'route', schoolOnly: false } });
    createLocalRepository(storage).setPreferences({ shortcuts: { ide: 'visualstudio', difficulty: '1', length: 20 } });
    expect(createLocalRepository(storage).getPreferences()).toEqual({
      code: { source: 'php', difficulty: '2', tag: 'pdo', query: 'route', schoolOnly: false },
      shortcuts: { ide: 'visualstudio', difficulty: '1', length: 20 },
    });
    expect(storage.getItem('vstr:prefs:v1')).not.toBeNull();
  });

  it('drop unknown or wrongly typed fields', () => {
    expect(
      sanitizePreferences({
        code: { source: 'php', difficulty: '4', schoolOnly: 'yes', extra: 1 },
        shortcuts: { ide: 'emacs', mode: 'recognition', length: -3 },
        other: {},
      }),
    ).toEqual({ code: { source: 'php' }, shortcuts: { mode: 'recognition' } });
    expect(sanitizePreferences('x')).toEqual({});
    expect(sanitizePreferences(null)).toEqual({});
  });

  it('survive a corrupted stored value', () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:prefs:v1', '{oops');
    const repo = createLocalRepository(storage);
    expect(repo.getPreferences()).toEqual({});
    repo.setPreferences({ commands: { source: 'git' } });
    expect(repo.getPreferences()).toEqual({ commands: { source: 'git' } });
  });
});
