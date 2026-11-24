import { describe, expect, it } from 'vitest';
import {
  FAST_MS,
  NEW_PER_DAY,
  QUEUE_CAP,
  applyAnswer,
  applyAnswers,
  boxCounts,
  cardKey,
  dailyQueue,
  emptySrs,
  gradeCommand,
  gradeShortcut,
  nextCard,
  parseCardKey,
  parseSrs,
  sessionAnswers,
  srsFromHistory,
} from '../src/engine/srs.ts';
import type { SrsCard, SrsState } from '../src/engine/srs.ts';
import { createLocalRepository } from '../src/storage/repository.ts';
import type { SessionResult, ShortcutSessionResult, TypingSessionResult } from '../src/storage/repository.ts';
import { MemoryStorage } from './storage-stubs.ts';

const D = '2026-11-24';

function card(box: SrsCard['box'], due: string, extra: Partial<SrsCard> = {}): SrsCard {
  return { box, due, firstSeen: '2026-11-01', lastSeen: '2026-11-01', reviews: 3, lapses: 0, ...extra };
}

function shortcutSession(date: string, attempts: [string, boolean, number][], mode: 'real' | 'recognition' = 'real'): ShortcutSessionResult {
  return {
    kind: 'shortcuts', id: `s-${date}-${attempts.length}`, date, ide: 'vscode', mode,
    attempts: attempts.map(([shortcutId, correct, timeMs]) => ({ shortcutId, correct, timeMs, mode, answer: '' })),
  };
}

function typingSession(date: string, language: string, itemId: string, wpm: number, accuracy: number): TypingSessionResult {
  return {
    kind: 'typing', id: `t-${date}-${itemId}`, date, itemId, language: language as TypingSessionResult['language'],
    chars: 20, durationMs: 10_000, wpm, accuracy, totalKeystrokes: 20, correctKeystrokes: 20, errorsByChar: {},
  };
}

describe('grading', () => {
  it('needs a right answer under the time limit to be fast', () => {
    expect(gradeShortcut(true, FAST_MS.real, 'real')).toBe('fast');
    expect(gradeShortcut(true, FAST_MS.real + 1, 'real')).toBe('slow');
    expect(gradeShortcut(true, 4000, 'recognition')).toBe('fast');
    expect(gradeShortcut(false, 500, 'real')).toBe('wrong');
  });

  it('grades a command by accuracy then speed', () => {
    expect(gradeCommand(0.85, 80)).toBe('wrong');
    expect(gradeCommand(0.95, 30)).toBe('fast');
    expect(gradeCommand(1, 12)).toBe('slow');
  });
});

describe('Leitner boxes', () => {
  it('promotes a right and fast answer by one box, with the interval of the new box', () => {
    expect(nextCard(card(2, D), 'fast', D)).toMatchObject({ box: 3, due: '2026-11-27', lastSeen: D, reviews: 4 });
    expect(nextCard(card(3, D), 'fast', D)).toMatchObject({ box: 4, due: '2026-12-01' });
    expect(nextCard(card(4, D), 'fast', D)).toMatchObject({ box: 5, due: '2026-12-10' });
  });

  it('never goes above box 5', () => {
    expect(nextCard(card(5, D), 'fast', D)).toMatchObject({ box: 5, due: '2026-12-10' });
  });

  it('keeps the box on a slow right answer', () => {
    expect(nextCard(card(3, D), 'slow', D)).toMatchObject({ box: 3, due: '2026-11-27', lapses: 0 });
    // Box 1 has no delay, but a right answer is never asked again the same day.
    expect(nextCard(card(1, D), 'slow', D)).toMatchObject({ box: 1, due: '2026-11-25' });
  });

  it('sends a mistake back to box 1, due today, and counts the lapse', () => {
    expect(nextCard(card(4, D), 'wrong', D)).toMatchObject({ box: 1, due: D, lapses: 1 });
  });

  it('starts a new card in box 1 (box 2 when answered fast)', () => {
    expect(nextCard(undefined, 'slow', D)).toEqual({ box: 1, due: '2026-11-25', firstSeen: D, lastSeen: D, reviews: 1, lapses: 0 });
    expect(nextCard(undefined, 'fast', D)).toMatchObject({ box: 2, due: '2026-11-25' });
    expect(nextCard(undefined, 'wrong', D)).toMatchObject({ box: 1, due: D, lapses: 0 });
  });

  it('gives no early credit before the due day, but still demotes a mistake', () => {
    const early = card(3, '2026-11-26');
    expect(nextCard(early, 'fast', D)).toMatchObject({ box: 3, due: '2026-11-26', lastSeen: D });
    expect(nextCard(early, 'wrong', D)).toMatchObject({ box: 1, due: D });
  });

  it('is unchanged by applying the same answer twice the same day', () => {
    for (const grade of ['fast', 'slow', 'wrong'] as const) {
      const once = nextCard(card(2, D), grade, D);
      const twice = nextCard(once, grade, D);
      expect({ ...twice, reviews: 0, lastSeen: '' }).toEqual({ ...once, reviews: 0, lastSeen: '' });
    }
  });

  it('does not modify the given state', () => {
    const state: SrsState = { version: 1, cards: { 'shortcut:a': card(2, D) } };
    const copy = structuredClone(state);
    applyAnswer(state, { key: 'shortcut:a', grade: 'fast', day: D });
    expect(state).toEqual(copy);
  });
});

describe('dailyQueue', () => {
  it('puts due reviews first (lowest box, oldest due), then new cards', () => {
    const state: SrsState = {
      version: 1,
      cards: {
        a: card(3, '2026-11-20'),
        b: card(1, D),
        c: card(3, '2026-11-18'),
        d: card(2, '2026-11-30'), // not due
      },
    };
    const q = dailyQueue(state, ['a', 'b', 'c', 'd', 'n1', 'n2'], D);
    expect(q.entries.map((e) => e.key)).toEqual(['b', 'c', 'a', 'n1', 'n2']);
    expect(q.entries.map((e) => e.isNew)).toEqual([false, false, false, true, true]);
    expect(q).toMatchObject({ dueCount: 3, reviewCount: 3, newCount: 2 });
  });

  it('is capped at 20 cards, reviews before new ones', () => {
    const cards: Record<string, SrsCard> = {};
    const keys: string[] = [];
    for (let i = 0; i < 25; i++) {
      keys.push(`due${String(i).padStart(2, '0')}`);
      cards[keys[i]] = card(1, D);
    }
    const q = dailyQueue({ version: 1, cards }, [...keys, 'new'], D);
    expect(q.entries).toHaveLength(QUEUE_CAP);
    expect(q.dueCount).toBe(25);
    expect(q.newCount).toBe(0);
  });

  it('limits the new cards of the day, counting those already started today', () => {
    const pool = Array.from({ length: 30 }, (_, i) => `n${i}`);
    expect(dailyQueue(emptySrs(), pool, D).newCount).toBe(NEW_PER_DAY);
    const started: SrsState = { version: 1, cards: { x: card(2, '2026-11-25', { firstSeen: D }), y: card(2, '2026-11-25', { firstSeen: D }) } };
    expect(dailyQueue(started, pool, D).newCount).toBe(NEW_PER_DAY - 2);
  });

  it('ignores stored cards that left the catalogue', () => {
    const state: SrsState = { version: 1, cards: { gone: card(1, D), kept: card(1, D) } };
    const q = dailyQueue(state, ['kept'], D);
    expect(q.entries.map((e) => e.key)).toEqual(['kept']);
    expect(q.dueCount).toBe(1);
  });

  it('empties itself once every card is answered right', () => {
    let state: SrsState = { version: 1, cards: { a: card(1, D), b: card(3, '2026-11-01') } };
    for (const e of dailyQueue(state, ['a', 'b'], D).entries) state = applyAnswer(state, { key: e.key, grade: 'slow', day: D });
    expect(dailyQueue(state, ['a', 'b'], D, QUEUE_CAP, 0).entries).toEqual([]);
    // The next day, the box-1 card comes back.
    expect(dailyQueue(state, ['a', 'b'], '2026-11-25').entries.map((e) => e.key)).toEqual(['a']);
  });

  it('counts the cards in each box', () => {
    const state: SrsState = { version: 1, cards: { a: card(1, D), b: card(5, D), c: card(5, D), gone: card(2, D) } };
    expect(boxCounts(state, ['a', 'b', 'c', 'new'])).toEqual({ boxes: [1, 0, 0, 0, 2], unseen: 1 });
  });
});

describe('history', () => {
  it('turns shortcut attempts and command lines into answers, but not snippets', () => {
    expect(sessionAnswers(shortcutSession('2026-11-24T09:00:00Z', [['a', true, 900], ['b', false, 900]]), 0)).toEqual([
      { key: 'shortcut:a', grade: 'fast', day: D },
      { key: 'shortcut:b', grade: 'wrong', day: D },
    ]);
    expect(sessionAnswers(typingSession('2026-11-24T09:00:00Z', 'git', 'git-status', 40, 1), 0)).toEqual([{ key: 'command:git-status', grade: 'fast', day: D }]);
    expect(sessionAnswers(typingSession('2026-11-24T09:00:00Z', 'php', 'php-x', 40, 1), 0)).toEqual([]);
  });

  it('dates the answers with the local day', () => {
    const late = shortcutSession('2026-11-23T23:30:00Z', [['a', true, 900]]);
    expect(sessionAnswers(late, 0)[0].day).toBe('2026-11-23');
    expect(sessionAnswers(late, -60)[0].day).toBe(D);
  });

  it('replays the history in date order', () => {
    const sessions: SessionResult[] = [
      shortcutSession('2026-11-22T10:00:00Z', [['a', true, 900]]), // later, given first
      shortcutSession('2026-11-20T10:00:00Z', [['a', true, 900]]),
    ];
    // 20th: new -> box 2 (due 21st); 22nd: due -> box 3.
    expect(srsFromHistory(sessions, 0).cards['shortcut:a']).toMatchObject({ box: 3, due: '2026-11-25', firstSeen: '2026-11-20', reviews: 2 });
  });
});

describe('parseSrs (corrupted data)', () => {
  it('rejects what is not an SRS state', () => {
    for (const bad of [null, 42, 'x', [], {}, { version: 2, cards: {} }, { version: 1, cards: [] }]) expect(parseSrs(bad)).toBeNull();
  });

  it('drops the malformed cards one by one', () => {
    const good = card(2, D);
    const parsed = parseSrs({
      version: 1,
      cards: {
        'shortcut:ok': good,
        'command:ok': { ...good, extra: 'ignored' },
        'shortcut:box0': { ...good, box: 0 },
        'shortcut:box6': { ...good, box: 6 },
        'shortcut:boxfloat': { ...good, box: 2.5 },
        'shortcut:date': { ...good, due: '2026-02-30' },
        'shortcut:neg': { ...good, lapses: -1 },
        'shortcut:null': null,
        'snippet:php-x': good,
      },
    });
    expect(Object.keys(parsed!.cards).sort()).toEqual(['command:ok', 'shortcut:ok']);
    expect(parsed!.cards['command:ok']).toEqual(good);
  });

  it('reads card keys', () => {
    expect(cardKey('command', 'git-log')).toBe('command:git-log');
    expect(parseCardKey('shortcut:vscode-a:b')).toEqual({ kind: 'shortcut', id: 'vscode-a:b' });
    expect(parseCardKey('php-x')).toBeNull();
  });
});

describe('repository (vstr:srs:v1)', () => {
  const s1 = shortcutSession('2026-11-20T10:00:00Z', [['a', true, 900], ['b', false, 900]]);

  it('builds the boxes from the history the first time, and stores them', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:sessions:v1', JSON.stringify([s1]));
    const srs = await createLocalRepository(storage).getSrs();
    expect(srs.cards['shortcut:a'].box).toBe(2);
    expect(srs.cards['shortcut:b'].box).toBe(1);
    expect(parseSrs(JSON.parse(storage.getItem('vstr:srs:v1')!))).toEqual(srs);
  });

  it('rebuilds from the history when the stored value is corrupted', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:sessions:v1', JSON.stringify([s1]));
    storage.setItem('vstr:srs:v1', '{not json');
    expect((await createLocalRepository(storage).getSrs()).cards['shortcut:a'].box).toBe(2);
  });

  it('applies each saved session to the stored boxes, and saves them', async () => {
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    await repo.getSrs();
    await repo.saveSession(shortcutSession(new Date().toISOString(), [['z', false, 100]]));
    expect((await repo.getSrs()).cards['shortcut:z'].box).toBe(1);
    const changed = applyAnswers(await repo.getSrs(), [{ key: 'command:git-x', grade: 'fast', day: D }]);
    expect(await repo.saveSrs(changed)).toBe(true);
    expect((await createLocalRepository(storage).getSrs()).cards['command:git-x'].box).toBe(2);
  });

  it('forgets the boxes when the history is cleared or replaced', async () => {
    const storage = new MemoryStorage();
    const repo = createLocalRepository(storage);
    await repo.saveSession(s1);
    await repo.getSrs();
    await repo.clearSessions();
    expect(storage.getItem('vstr:srs:v1')).toBeNull();
    expect((await repo.getSrs()).cards).toEqual({});
  });

  it('accepts the review flag on a session, and rejects a wrong one', async () => {
    const storage = new MemoryStorage();
    storage.setItem('vstr:sessions:v1', JSON.stringify([{ ...s1, review: 'srs' }, { ...s1, id: 'bad', review: 'yes' }]));
    expect((await createLocalRepository(storage).listSessions()).map((s) => s.id)).toEqual([s1.id]);
  });
});
