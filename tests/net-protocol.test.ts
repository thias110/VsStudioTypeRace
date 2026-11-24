import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RACE_CONFIG,
  MAX_PAYLOAD_BYTES,
  encode,
  isRaceConfig,
  ordinal,
  parseClientMessage,
  parseServerMessage,
  sanitizeName,
} from '../src/net/protocol.ts';
import { pickRaceItem, raceCandidates } from '../src/net/race-items.ts';
import type { RaceItem } from '../src/net/race-items.ts';

const raw = (type: string, payload: unknown, v: unknown = 1) => JSON.stringify({ v, type, payload });

describe('sanitizeName', () => {
  it('trims, collapses spaces and caps at 20 characters', () => {
    expect(sanitizeName('  Alice   B  ')).toBe('Alice B');
    expect(sanitizeName('x'.repeat(30))).toBe('x'.repeat(20));
    // Characters, not UTF-16 units.
    expect(sanitizeName('é'.repeat(25))).toBe('é'.repeat(20));
    expect(sanitizeName('🙂'.repeat(25))).toHaveLength(40);
  });

  it('removes control and invisible formatting characters (bidi overrides, zero width)', () => {
    expect(sanitizeName('Ali\u202Ece\u200B\n')).toBe('Alice');
    expect(sanitizeName('<b>x</b>')).toBe('<b>x</b>'); // shown with textContent, never parsed
  });

  it('rejects empty or non-string names', () => {
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName('\u200B\u200B')).toBeNull();
    expect(sanitizeName(42)).toBeNull();
    expect(sanitizeName('a'.repeat(500))).toBeNull();
  });
});

describe('isRaceConfig', () => {
  it('accepts the default and every known source of the family', () => {
    expect(isRaceConfig(DEFAULT_RACE_CONFIG)).toBe(true);
    expect(isRaceConfig({ family: 'commands', source: 'git', schoolOnly: false, difficulty: 'all' })).toBe(true);
    expect(isRaceConfig({ family: 'code', source: 'php', schoolOnly: true, difficulty: '3' })).toBe(true);
  });

  it('rejects a source of the other family, unknown values and extra keys', () => {
    expect(isRaceConfig({ family: 'code', source: 'git', schoolOnly: true, difficulty: '1' })).toBe(false);
    expect(isRaceConfig({ family: 'shortcuts', source: 'all', schoolOnly: true, difficulty: '1' })).toBe(false);
    expect(isRaceConfig({ ...DEFAULT_RACE_CONFIG, difficulty: 4 })).toBe(false);
    expect(isRaceConfig({ ...DEFAULT_RACE_CONFIG, extra: 1 })).toBe(false);
  });
});

describe('parseClientMessage', () => {
  it('accepts well-formed messages', () => {
    expect(parseClientMessage(encode('hello', { name: 'Alice' }))).toMatchObject({ ok: true, message: { type: 'hello' } });
    expect(parseClientMessage(encode('hello', { name: 'Alice', token: 'abc-123' })).ok).toBe(true);
    expect(parseClientMessage(encode('room:list', {})).ok).toBe(true);
    expect(parseClientMessage(encode('room:create', { name: 'Salle 1', config: DEFAULT_RACE_CONFIG })).ok).toBe(true);
    expect(parseClientMessage(encode('race:progress', { raceId: 'race-1', chars: 12 })).ok).toBe(true);
    expect(parseClientMessage(encode('race:finish', { raceId: 'race-1', durationMs: 12_000, wpm: 60, accuracy: 0.95 })).ok).toBe(true);
  });

  it('rejects anything else, without throwing', () => {
    const bad = [
      'not json',
      '[]',
      'null',
      raw('hello', { name: 'A' }, 2),
      raw('unknown', {}),
      raw('__proto__', {}),
      raw('hello', { name: '' }),
      raw('hello', { name: 'A', admin: true }),
      raw('hello', { name: 'A', token: 'bad token!' }),
      raw('room:list', { x: 1 }),
      raw('room:join', { roomId: '../etc' }),
      raw('race:progress', { raceId: 'r', chars: -1 }),
      raw('race:progress', { raceId: 'r', chars: 1.5 }),
      raw('race:finish', { raceId: 'r', durationMs: 0, wpm: 60, accuracy: 1 }),
      raw('race:finish', { raceId: 'r', durationMs: 1000, wpm: 60, accuracy: 1.2 }),
      raw('player:ready', { ready: 'yes' }),
      JSON.stringify({ v: 1, type: 'room:list', payload: {}, extra: true }),
    ];
    for (const b of bad) expect(parseClientMessage(b).ok, b).toBe(false);
    expect(parseClientMessage(raw('hello', { name: 'A' }, 2))).toEqual({ ok: false, code: 'bad_version' });
  });

  it('rejects messages larger than the payload limit', () => {
    const big = raw('hello', { name: 'A', token: 'x'.repeat(MAX_PAYLOAD_BYTES) });
    expect(parseClientMessage(big)).toEqual({ ok: false, code: 'bad_message' });
  });
});

describe('parseServerMessage', () => {
  it('checks the server messages too', () => {
    expect(parseServerMessage(encode('time:pong', { clientSentAt: 1, serverNow: 2 })).ok).toBe(true);
    expect(parseServerMessage(encode('error', { code: 'room_full', message: 'plein' })).ok).toBe(true);
    expect(parseServerMessage(raw('error', { code: 'nope', message: 'x' })).ok).toBe(false);
    expect(parseServerMessage(raw('room:snapshot', { room: { id: 'r' }, you: 'p1' })).ok).toBe(false);
    expect(parseServerMessage(42).ok).toBe(false);
  });
});

describe('ordinal', () => {
  it('says 1er, 2e, 3e', () => {
    expect([1, 2, 3].map(ordinal)).toEqual(['1er', '2e', '3e']);
  });
});

describe('race items', () => {
  const items: RaceItem[] = [
    { id: 'php-a', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: 40 },
    { id: 'php-b', family: 'code', source: 'php', tags: [], difficulty: 1, length: 50 },
    { id: 'sql-a', family: 'code', source: 'sql', tags: [], difficulty: 2, length: 80 },
    { id: 'git-a', family: 'commands', source: 'git', tags: [], difficulty: 1, length: 20 },
  ];

  it('filters by family, source, difficulty and school style (when the selection has some)', () => {
    expect(raceCandidates(items, { family: 'code', source: 'all', schoolOnly: true, difficulty: '1' }).map((i) => i.id)).toEqual(['php-a']);
    expect(raceCandidates(items, { family: 'code', source: 'all', schoolOnly: false, difficulty: 'all' }).map((i) => i.id)).toEqual(['php-a', 'php-b', 'sql-a']);
    // No school snippet in SQL: the option does not empty the list.
    expect(raceCandidates(items, { family: 'code', source: 'sql', schoolOnly: true, difficulty: 'all' }).map((i) => i.id)).toEqual(['sql-a']);
    expect(raceCandidates(items, { family: 'commands', source: 'all', schoolOnly: true, difficulty: 'all' }).map((i) => i.id)).toEqual(['git-a']);
  });

  it('picks at random, avoiding the previous text when possible', () => {
    const config = { family: 'code', source: 'php', schoolOnly: false, difficulty: 'all' } as const;
    expect(pickRaceItem(items, config, () => 0, 'php-a')?.id).toBe('php-b');
    expect(pickRaceItem(items, config, () => 0.999, null)?.id).toBe('php-b');
    expect(pickRaceItem(items, { ...config, source: 'yaml' }, () => 0)).toBeNull();
  });
});
