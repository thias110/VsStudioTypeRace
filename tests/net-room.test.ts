import { describe, expect, it } from 'vitest';
import { COUNTDOWN_MS, DEFAULT_RACE_CONFIG, FINISH_GRACE_MS, MAX_PLAYERS_PER_ROOM, MAX_RACE_MS, RESUME_WINDOW_MS } from '../src/net/protocol.ts';
import { Lobby, Room, maxPlausibleChars, speed, standings } from '../src/net/room.ts';
import type { RoomDeps } from '../src/net/room.ts';

const LENGTH = 100;

function deps(): RoomDeps {
  let n = 0;
  return {
    items: [
      { id: 'php-a', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: LENGTH },
      { id: 'php-b', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: LENGTH },
    ],
    random: () => 0,
    newId: (p) => `${p}-${++n}`,
  };
}

/** A room with `n` ready players p1…pn, p1 host. */
function readyRoom(n = 2): Room {
  const room = new Room('room-x', 'Salle', DEFAULT_RACE_CONFIG, deps());
  for (let i = 1; i <= n; i++) {
    expect(room.join(`p${i}`, `Joueur ${i}`)).toEqual({ ok: true });
    room.setReady(`p${i}`, true);
  }
  return room;
}

/** Started at t=0: GO at COUNTDOWN_MS. */
function racingRoom(n = 2): { room: Room; raceId: string; go: number } {
  const room = readyRoom(n);
  expect(room.start('p1', 0)).toEqual({ ok: true });
  room.tick(COUNTDOWN_MS);
  return { room, raceId: room.view().raceId!, go: COUNTDOWN_MS };
}

describe('helpers', () => {
  it('computes speed and the plausible maximum', () => {
    expect(speed(100, 60_000)).toBe(20);
    expect(speed(0, 1000)).toBe(0);
    // 350 wpm = 29.2 characters per second, plus the tolerance.
    expect(maxPlausibleChars(1000)).toBe(72);
  });

  it('ranks by order of arrival, then by progress', () => {
    const rows = standings([
      { id: 'a', name: 'A', status: 'racing', finishedAt: null, chars: 50 },
      { id: 'b', name: 'B', status: 'finished', finishedAt: 2000, chars: 100 },
      { id: 'c', name: 'C', status: 'finished', finishedAt: 1000, chars: 100 },
      { id: 'd', name: 'D', status: 'left', finishedAt: null, chars: 70 },
    ] as const);
    expect(rows.map((r) => [r.id, r.rank])).toEqual([['c', 1], ['b', 2], ['d', null], ['a', null]]);
  });
});

describe('Room: lobby', () => {
  it('gives the host to the first player and a free lane to each', () => {
    const room = readyRoom(3);
    expect(room.hostId).toBe('p1');
    expect(room.view().players.map((p) => p.lane)).toEqual([0, 1, 2]);
    room.leave('p2');
    room.join('p4', 'Quatre');
    expect(room.view().players.find((p) => p.id === 'p4')?.lane).toBe(1);
  });

  it('refuses a seventh player', () => {
    const room = readyRoom(MAX_PLAYERS_PER_ROOM);
    expect(room.join('late', 'Late')).toEqual({ ok: false, code: 'room_full' });
  });

  it('starts only by the host, with two ready players at least', () => {
    const room = readyRoom(1);
    expect(room.start('p1', 0)).toEqual({ ok: false, code: 'not_enough_players' });
    room.join('p2', 'Deux');
    expect(room.start('p2', 0)).toEqual({ ok: false, code: 'not_host' });
    expect(room.start('p1', 0)).toEqual({ ok: false, code: 'not_ready' });
    room.setReady('p2', true);
    expect(room.start('p1', 0)).toEqual({ ok: true });
    expect(room.view()).toMatchObject({ phase: 'countdown', itemId: 'php-a', startAt: COUNTDOWN_MS });
  });

  it('refuses to start when no text matches the settings', () => {
    const room = readyRoom(2);
    room.configure('p1', { ...DEFAULT_RACE_CONFIG, source: 'yaml' });
    room.setReady('p1', true);
    room.setReady('p2', true);
    expect(room.start('p1', 0)).toEqual({ ok: false, code: 'no_item' });
  });

  it('lets only the host change the settings, which resets the ready flags', () => {
    const room = readyRoom(2);
    expect(room.configure('p2', DEFAULT_RACE_CONFIG)).toEqual({ ok: false, code: 'not_host' });
    expect(room.configure('p1', { ...DEFAULT_RACE_CONFIG, difficulty: 'all' })).toEqual({ ok: true });
    expect(room.view().players.every((p) => !p.ready)).toBe(true);
  });

  it('transfers the host role, explicitly or when the host leaves', () => {
    const room = readyRoom(3);
    expect(room.giveHost('p2', 'p3')).toEqual({ ok: false, code: 'not_host' });
    expect(room.giveHost('p1', 'nobody')).toEqual({ ok: false, code: 'unknown_player' });
    expect(room.giveHost('p1', 'p3')).toEqual({ ok: true });
    expect(room.hostId).toBe('p3');
    room.leave('p3');
    expect(room.hostId).toBe('p1');
  });
});

describe('Room: race', () => {
  it('goes LOBBY → COUNTDOWN → RACING at the start time', () => {
    const room = readyRoom(2);
    room.start('p1', 0);
    expect(room.tick(COUNTDOWN_MS - 1)).toEqual([]);
    expect(room.tick(COUNTDOWN_MS)).toEqual([{ type: 'racing' }]);
    expect(room.phase).toBe('racing');
  });

  it('refuses progress before the start and implausible progress', () => {
    const room = readyRoom(2);
    room.start('p1', 0);
    const raceId = room.view().raceId!;
    expect(room.progress('p1', raceId, 1, 100)).toEqual({ ok: false, code: 'too_early' });
    room.tick(COUNTDOWN_MS);
    expect(room.progress('p1', 'race-other', 1, COUNTDOWN_MS + 100)).toEqual({ ok: false, code: 'not_racing' });
    expect(room.progress('p1', raceId, 99, COUNTDOWN_MS + 100)).toEqual({ ok: false, code: 'implausible' });
    expect(room.progress('p1', raceId, 10, COUNTDOWN_MS + 2000)).toEqual({ ok: true });
    expect(room.progress('p1', raceId, LENGTH + 1, COUNTDOWN_MS + 60_000)).toEqual({ ok: false, code: 'implausible' });
    expect(room.raceState(COUNTDOWN_MS + 2000)?.racers.find((r) => r.id === 'p1')).toMatchObject({ chars: 10, wpm: 60, status: 'racing' });
  });

  it('ranks in order of arrival and checks the duration against the server clock', () => {
    const { room, raceId, go } = racingRoom(3);
    // 20 s by the client, 30 s by the server: refused.
    expect(room.finish('p2', raceId, { durationMs: 20_000, accuracy: 1 }, go + 30_000)).toEqual({ ok: false, code: 'implausible' });
    // 100 characters in 3 s = 400 wpm: refused.
    expect(room.finish('p2', raceId, { durationMs: 3000, accuracy: 1 }, go + 3000)).toEqual({ ok: false, code: 'implausible' });
    expect(room.finish('p2', raceId, { durationMs: 30_400, accuracy: 0.97 }, go + 30_000)).toEqual({ ok: true });
    expect(room.finish('p2', raceId, { durationMs: 31_000, accuracy: 1 }, go + 31_000)).toEqual({ ok: false, code: 'wrong_phase' });
    expect(room.finish('p1', raceId, { durationMs: 32_000, accuracy: 1 }, go + 32_000)).toEqual({ ok: true });
    const state = room.raceState(go + 32_000)!;
    expect(state.deadlineAt).toBe(go + 30_000 + FINISH_GRACE_MS);
    expect(state.racers.map((r) => [r.id, r.rank, r.status])).toEqual([['p2', 1, 'finished'], ['p1', 2, 'finished'], ['p3', null, 'racing']]);
    expect(state.racers[0]).toMatchObject({ durationMs: 30_400, wpm: 39.5 });
  });

  it('ends when everyone finished', () => {
    const { room, raceId, go } = racingRoom(2);
    room.finish('p1', raceId, { durationMs: 30_000, accuracy: 1 }, go + 30_000);
    room.finish('p2', raceId, { durationMs: 40_000, accuracy: 0.9 }, go + 40_000);
    expect(room.tick(go + 40_050)).toEqual([{ type: 'results' }]);
    const res = room.results(go + 40_050)!;
    expect(res.results.map((r) => [r.id, r.rank, r.accuracy])).toEqual([['p1', 1, 1], ['p2', 2, 0.9]]);
  });

  it('gives the others 45 s after the first finish, then marks them DNF', () => {
    const { room, raceId, go } = racingRoom(3);
    room.progress('p3', raceId, 40, go + 20_000);
    room.finish('p1', raceId, { durationMs: 30_000, accuracy: 1 }, go + 30_000);
    expect(room.tick(go + 30_000 + FINISH_GRACE_MS - 1)).toEqual([]);
    expect(room.tick(go + 30_000 + FINISH_GRACE_MS)).toEqual([{ type: 'results' }]);
    const res = room.results(go + 80_000)!.results;
    expect(res.map((r) => [r.id, r.status, r.rank])).toEqual([['p1', 'finished', 1], ['p3', 'dnf', null], ['p2', 'dnf', null]]);
  });

  it('ends a race nobody finishes after the maximum duration', () => {
    const { room, go } = racingRoom(2);
    expect(room.tick(go + MAX_RACE_MS)).toEqual([{ type: 'results' }]);
  });

  it('does not wait for a player who left or dropped (DNF without blocking)', () => {
    const { room, raceId, go } = racingRoom(3);
    room.leave('p2');
    room.drop('p3', go + 20_000);
    room.finish('p1', raceId, { durationMs: 30_000, accuracy: 1 }, go + 30_000);
    expect(room.tick(go + 30_000)).toEqual([{ type: 'results' }]);
    const res = room.results(go + 30_000)!.results;
    expect(res.find((r) => r.id === 'p2')?.status).toBe('left');
    expect(res.find((r) => r.id === 'p3')?.status).toBe('dnf');
  });

  it('lets a dropped player come back within the window, removes them after', () => {
    const { room, go } = racingRoom(3);
    room.drop('p2', go);
    room.resume('p2');
    expect(room.view().players.find((p) => p.id === 'p2')?.connected).toBe(true);
    room.drop('p3', go);
    expect(room.tick(go + RESUME_WINDOW_MS - 1)).toEqual([]);
    expect(room.tick(go + RESUME_WINDOW_MS)).toEqual([{ type: 'expired', playerId: 'p3' }]);
    expect(room.has('p3')).toBe(false);
  });

  it('makes late arrivals spectators, then players after the rematch', () => {
    const { room, raceId, go } = racingRoom(2);
    expect(room.join('late', 'En retard')).toEqual({ ok: true });
    expect(room.view().players.find((p) => p.id === 'late')?.spectator).toBe(true);
    expect(room.progress('late', raceId, 1, go + 1000)).toEqual({ ok: false, code: 'not_racing' });
    room.finish('p1', raceId, { durationMs: 30_000, accuracy: 1 }, go + 30_000);
    room.finish('p2', raceId, { durationMs: 31_000, accuracy: 1 }, go + 31_000);
    room.tick(go + 31_000);
    expect(room.rematch('p2')).toEqual({ ok: false, code: 'not_host' });
    expect(room.rematch('p1')).toEqual({ ok: true });
    expect(room.view()).toMatchObject({ phase: 'lobby' });
    expect(room.view().players.every((p) => !p.spectator && !p.ready)).toBe(true);
    // The next race takes another text.
    for (const id of ['p1', 'p2', 'late']) room.setReady(id, true);
    room.start('p1', 100_000);
    expect(room.view().itemId).toBe('php-b');
  });

  it('moves the host role when the host drops during a race', () => {
    const { room, go } = racingRoom(2);
    room.drop('p1', go);
    expect(room.hostId).toBe('p2');
  });
});

describe('Lobby', () => {
  it('caps the number of rooms and closes empty ones', () => {
    const lobby = new Lobby(deps(), 2);
    const a = lobby.create('p1', 'Un', 'Salle A', DEFAULT_RACE_CONFIG);
    expect(a.ok).toBe(true);
    expect(lobby.create('p1', 'Un', 'Salle B', DEFAULT_RACE_CONFIG)).toEqual({ ok: false, code: 'already_in_room' });
    lobby.create('p2', 'Deux', 'Salle B', DEFAULT_RACE_CONFIG);
    expect(lobby.create('p3', 'Trois', 'Salle C', DEFAULT_RACE_CONFIG)).toEqual({ ok: false, code: 'too_many_rooms' });
    expect(lobby.list().map((r) => r.name)).toEqual(['Salle A', 'Salle B']);
    const roomA = a.ok ? a.room : null;
    expect(lobby.join('p3', 'Trois', roomA!.id)).toMatchObject({ ok: true });
    expect(lobby.join('p4', 'Quatre', 'room-none')).toEqual({ ok: false, code: 'room_not_found' });
    expect(lobby.leave('p1')?.id).toBe(roomA!.id);
    expect(lobby.leave('p3')).toBeUndefined();
    expect(lobby.list().map((r) => r.name)).toEqual(['Salle B']);
  });

  it('forgets expired players and closes the room they leave empty', () => {
    const lobby = new Lobby(deps());
    const r = lobby.create('p1', 'Un', 'Salle', DEFAULT_RACE_CONFIG);
    if (!r.ok) throw new Error('create');
    r.room.drop('p1', 0);
    const changed = lobby.tick(RESUME_WINDOW_MS);
    expect(changed[0].events).toEqual([{ type: 'expired', playerId: 'p1' }]);
    expect(lobby.roomOf('p1')).toBeUndefined();
    expect(lobby.list()).toEqual([]);
  });
});
