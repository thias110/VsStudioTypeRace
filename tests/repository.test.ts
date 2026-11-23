import { describe, expect, it } from 'vitest';
import { createLocalRepository } from '../src/storage/repository.ts';
import type { TypingSessionResult } from '../src/storage/repository.ts';

/** In-memory stand-in for window.localStorage. */
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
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
