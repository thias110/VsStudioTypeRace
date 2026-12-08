// Room state machine of the LAN races: LOBBY → COUNTDOWN → RACING → RESULTS → LOBBY.
// A room plays a race or a quiz game (its RACING phase is then the questions, see quiz-game.ts).
// Pure: no network, no timers. The server feeds it the messages and the current time
// (`now`, server milliseconds) and calls `tick(now)` regularly; everything is unit-tested.
import {
  COUNTDOWN_MS,
  DURATION_TOLERANCE_MS,
  FINISH_GRACE_MS,
  MAX_PLAYERS_PER_ROOM,
  MAX_RACE_MS,
  MAX_ROOMS,
  MAX_WPM,
  MIN_PLAYERS_TO_START,
  RESUME_WINDOW_MS,
} from './protocol.ts';
import { isQuizConfig } from './protocol.ts';
import type { ErrorCode, QuizConfig, QuizJokerPayload, RoomConfig, RaceResult, RaceResultsPayload, RaceStatePayload, RacerStatus, RacerView, RoomPhase, RoomSummary, RoomView } from './protocol.ts';
import { pickRaceItem } from './race-items.ts';
import type { RaceItem } from './race-items.ts';
import { QuizGame } from './quiz-game.ts';
import type { QuizAnswerInput } from './quiz-game.ts';
import { pickQuestions, quizPool } from '../engine/quiz.ts';
import type { JokerId, QuizSourceQuestion } from '../engine/quiz.ts';

export type Result = { ok: true } | { ok: false; code: ErrorCode };

const OK: Result = { ok: true };
const fail = (code: ErrorCode): Result => ({ ok: false, code });

export interface RoomDeps {
  items: readonly RaceItem[];
  random: () => number;
  /** Unique ids for races (and rooms in the lobby). */
  newId: (prefix: string) => string;
  /** Quiz categories (data/quiz/); none: quiz rooms cannot start. */
  quiz?: readonly QuizBank[];
}

/** A quiz category as the server keeps it. */
export interface QuizBank {
  id: string;
  group: string;
  questions: readonly QuizSourceQuestion[];
}

interface Member {
  id: string;
  name: string;
  ready: boolean;
  spectator: boolean;
  connected: boolean;
  droppedAt: number | null;
  lane: number;
}

interface Racer {
  id: string;
  name: string;
  lane: number;
  chars: number;
  status: RacerStatus;
  /** Server time of the finish message: the order of arrival. */
  finishedAt: number | null;
  durationMs: number | null;
  wpm: number | null;
  accuracy: number | null;
}

interface Race {
  raceId: string;
  itemId: string;
  length: number;
  startAt: number;
  deadlineAt: number | null;
  racers: Map<string, Racer>;
  finishOrder: string[];
}

/** Words per minute for `chars` characters in `ms` (TypeRacer definition). */
export function speed(chars: number, ms: number): number {
  return chars > 0 && ms > 0 ? chars / 5 / (ms / 60_000) : 0;
}

/** Most characters that can plausibly be typed in `elapsedMs` (MAX_WPM, plus a few for clock jitter). */
export function maxPlausibleChars(elapsedMs: number): number {
  return Math.floor(Math.max(0, elapsedMs + DURATION_TOLERANCE_MS) * (MAX_WPM * 5) / 60_000);
}

/**
 * Standing of a race: finished players in their order of arrival, then the others by
 * characters typed (then name). Only finished players get a rank.
 */
export function standings<T extends { status: RacerStatus; finishedAt: number | null; chars: number; name: string; id: string }>(racers: readonly T[]): (T & { rank: number | null })[] {
  const finished = racers.filter((r) => r.status === 'finished').sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0) || a.id.localeCompare(b.id));
  const others = racers.filter((r) => r.status !== 'finished').sort((a, b) => b.chars - a.chars || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [...finished.map((r, i) => ({ ...r, rank: i + 1 })), ...others.map((r) => ({ ...r, rank: null }))];
}

export type RoomEvent =
  | { type: 'racing' }
  | { type: 'results' }
  /** Quiz: a new question is asked, or the current one is revealed. */
  | { type: 'question' }
  | { type: 'reveal' }
  /** A dropped player did not come back in time and was removed. */
  | { type: 'expired'; playerId: string };

export class Room {
  readonly id: string;
  readonly name: string;
  hostId = '';
  config: RoomConfig;
  phase: RoomPhase = 'lobby';
  private members: Member[] = [];
  private race: Race | null = null;
  private game: QuizGame | null = null;
  private readonly deps: RoomDeps;

  constructor(id: string, name: string, config: RoomConfig, deps: RoomDeps) {
    this.id = id;
    this.name = name;
    this.config = { ...config };
    this.deps = deps;
  }

  get size(): number {
    return this.members.length;
  }

  has(playerId: string): boolean {
    return this.members.some((m) => m.id === playerId);
  }

  private member(playerId: string): Member | undefined {
    return this.members.find((m) => m.id === playerId);
  }

  view(): RoomView {
    return {
      id: this.id,
      name: this.name,
      phase: this.phase,
      hostId: this.hostId,
      config: { ...this.config },
      players: this.members.map((m) => ({ id: m.id, name: m.name, ready: m.ready, spectator: m.spectator, connected: m.connected, lane: m.lane })),
      raceId: this.race?.raceId ?? this.game?.gameId ?? null,
      itemId: this.race?.itemId ?? null,
      startAt: this.race?.startAt ?? this.game?.startAt ?? null,
    };
  }

  summary(): RoomSummary {
    return { id: this.id, name: this.name, phase: this.phase, players: this.members.length, maxPlayers: MAX_PLAYERS_PER_ROOM, config: { ...this.config } };
  }

  /** Arriving during a countdown or a race: spectator until the next race. */
  join(playerId: string, name: string): Result {
    if (this.has(playerId)) return fail('already_in_room');
    if (this.members.length >= MAX_PLAYERS_PER_ROOM) return fail('room_full');
    const used = new Set(this.members.map((m) => m.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    const spectator = this.phase === 'countdown' || this.phase === 'racing';
    this.members.push({ id: playerId, name, ready: false, spectator, connected: true, droppedAt: null, lane });
    if (!this.hostId) this.hostId = playerId;
    return OK;
  }

  /** Leaving (or expired): a player still racing is marked as left, the race goes on without them. */
  leave(playerId: string): void {
    const m = this.member(playerId);
    if (!m) return;
    this.members = this.members.filter((x) => x !== m);
    const racer = this.race?.racers.get(playerId);
    if (racer && racer.status === 'racing' && (this.phase === 'countdown' || this.phase === 'racing')) racer.status = 'left';
    if (this.game && (this.phase === 'countdown' || this.phase === 'racing')) this.game.leave(playerId);
    if (this.hostId === playerId) this.hostId = this.nextHost();
  }

  /** The connection dropped: kept for RESUME_WINDOW_MS, never blocking the race meanwhile. */
  drop(playerId: string, now: number): void {
    const m = this.member(playerId);
    if (!m) return;
    m.connected = false;
    m.droppedAt = now;
    if (this.phase === 'lobby' || this.phase === 'results') m.ready = false;
    if (this.hostId === playerId) {
      const next = this.nextHost();
      if (next) this.hostId = next;
    }
  }

  resume(playerId: string): void {
    const m = this.member(playerId);
    if (!m) return;
    m.connected = true;
    m.droppedAt = null;
    if (!this.member(this.hostId)?.connected) this.hostId = playerId;
  }

  /** First connected member in join order (or the first member at all). */
  private nextHost(): string {
    return (this.members.find((m) => m.connected) ?? this.members[0])?.id ?? '';
  }

  setReady(playerId: string, ready: boolean): Result {
    const m = this.member(playerId);
    if (!m) return fail('not_in_room');
    if (this.phase !== 'lobby') return fail('wrong_phase');
    m.ready = ready;
    return OK;
  }

  configure(playerId: string, config: RoomConfig): Result {
    if (!this.has(playerId)) return fail('not_in_room');
    if (playerId !== this.hostId) return fail('not_host');
    if (this.phase !== 'lobby' && this.phase !== 'results') return fail('wrong_phase');
    this.config = { ...config };
    // New settings: everyone confirms again.
    for (const m of this.members) m.ready = false;
    return OK;
  }

  giveHost(playerId: string, targetId: string): Result {
    if (!this.has(playerId)) return fail('not_in_room');
    if (playerId !== this.hostId) return fail('not_host');
    const target = this.member(targetId);
    if (!target || !target.connected) return fail('unknown_player');
    this.hostId = targetId;
    return OK;
  }

  /** Connected players who would race (spectators excluded). */
  private contenders(): Member[] {
    return this.members.filter((m) => m.connected && !m.spectator);
  }

  start(playerId: string, now: number): Result {
    if (!this.has(playerId)) return fail('not_in_room');
    if (playerId !== this.hostId) return fail('not_host');
    if (this.phase !== 'lobby') return fail('wrong_phase');
    const players = this.contenders();
    if (players.length < MIN_PLAYERS_TO_START) return fail('not_enough_players');
    if (!players.every((m) => m.ready)) return fail('not_ready');
    if (isQuizConfig(this.config)) return this.startQuiz(this.config, players, now);
    const item = pickRaceItem(this.deps.items, this.config, this.deps.random, this.race?.itemId ?? null);
    if (!item) return fail('no_item');
    this.race = {
      raceId: this.deps.newId('race'),
      itemId: item.id,
      length: item.length,
      startAt: now + COUNTDOWN_MS,
      deadlineAt: null,
      racers: new Map(players.map((m) => [m.id, { id: m.id, name: m.name, lane: m.lane, chars: 0, status: 'racing', finishedAt: null, durationMs: null, wpm: null, accuracy: null }])),
      finishOrder: [],
    };
    this.game = null;
    // Dropped members are not in this race: they watch it if they come back.
    for (const m of this.members) {
      if (!this.race.racers.has(m.id)) m.spectator = true;
      m.ready = false;
    }
    this.phase = 'countdown';
    return OK;
  }

  private startQuiz(config: QuizConfig, players: Member[], now: number): Result {
    const pool = quizPool(this.deps.quiz ?? [], config.category);
    const questions = pickQuestions(pool, config.mode, config.count, this.deps.random);
    if (questions.length === 0) return fail('no_item');
    this.game = new QuizGame({
      gameId: this.deps.newId('quiz'),
      mode: config.mode,
      questions,
      players: players.map((m) => ({ id: m.id, name: m.name, lane: m.lane })),
      startAt: now + COUNTDOWN_MS,
      random: this.deps.random,
    });
    this.race = null;
    for (const m of this.members) {
      if (!this.game.isPlayer(m.id)) m.spectator = true;
      m.ready = false;
    }
    this.phase = 'countdown';
    return OK;
  }

  /** The quiz game of the room (current or last), null for a race. */
  get quiz(): QuizGame | null {
    return this.game;
  }

  private quizTurn(playerId: string): Result {
    if (!this.has(playerId)) return fail('not_in_room');
    if (!this.game || !this.game.isPlayer(playerId)) return fail('not_playing');
    if (this.phase === 'countdown') return fail('too_early');
    if (this.phase !== 'racing') return fail('wrong_phase');
    return OK;
  }

  quizAnswer(playerId: string, gameId: string, index: number, input: QuizAnswerInput, now: number): Result {
    const r = this.quizTurn(playerId);
    return r.ok ? this.game!.answer(playerId, gameId, index, input, now) : r;
  }

  quizJoker(playerId: string, gameId: string, index: number, joker: JokerId, now: number): { ok: true; effect: QuizJokerPayload } | { ok: false; code: ErrorCode } {
    const r = this.quizTurn(playerId);
    return r.ok ? this.game!.joker(playerId, gameId, index, joker, now) : r;
  }

  private activeRacer(playerId: string, raceId: string, now: number): { ok: true; racer: Racer; race: Race } | { ok: false; code: ErrorCode } {
    const race = this.race;
    if (!race || race.raceId !== raceId) return { ok: false, code: 'not_racing' };
    const racer = race.racers.get(playerId);
    if (!racer || !this.has(playerId)) return { ok: false, code: 'not_racing' };
    if (this.phase === 'countdown' || now < race.startAt) return { ok: false, code: 'too_early' };
    if (this.phase !== 'racing' || racer.status !== 'racing') return { ok: false, code: 'wrong_phase' };
    return { ok: true, racer, race };
  }

  /** Characters typed correctly so far (may go down after a Backspace). */
  progress(playerId: string, raceId: string, chars: number, now: number): Result {
    const r = this.activeRacer(playerId, raceId, now);
    if (!r.ok) return r;
    if (chars > r.race.length || chars > maxPlausibleChars(now - r.race.startAt)) return fail('implausible');
    r.racer.chars = chars;
    return OK;
  }

  /**
   * The whole text typed. The order of arrival is the order in which the server receives the
   * finishes; the duration of the client is kept when it agrees with the server's (±DURATION_TOLERANCE_MS).
   */
  finish(playerId: string, raceId: string, run: { durationMs: number; accuracy: number }, now: number): Result {
    const r = this.activeRacer(playerId, raceId, now);
    if (!r.ok) return r;
    const { race, racer } = r;
    const serverMs = now - race.startAt;
    if (Math.abs(run.durationMs - serverMs) > DURATION_TOLERANCE_MS) return fail('implausible');
    const wpm = speed(race.length, run.durationMs);
    if (wpm > MAX_WPM) return fail('implausible');
    racer.chars = race.length;
    racer.status = 'finished';
    racer.finishedAt = now;
    racer.durationMs = Math.round(run.durationMs);
    racer.wpm = Math.round(wpm * 10) / 10;
    racer.accuracy = run.accuracy;
    race.finishOrder.push(playerId);
    race.deadlineAt ??= now + FINISH_GRACE_MS;
    return OK;
  }

  /** Back to the lobby for another race (host only, after the results). */
  rematch(playerId: string): Result {
    if (!this.has(playerId)) return fail('not_in_room');
    if (playerId !== this.hostId) return fail('not_host');
    if (this.phase !== 'results') return fail('wrong_phase');
    this.phase = 'lobby';
    for (const m of this.members) {
      m.spectator = false;
      m.ready = false;
    }
    return OK;
  }

  /** Advances the clock: start of the race, its end, expired players. */
  tick(now: number): RoomEvent[] {
    const events: RoomEvent[] = [];
    for (const m of [...this.members]) {
      if (!m.connected && m.droppedAt !== null && now - m.droppedAt >= RESUME_WINDOW_MS) {
        this.leave(m.id);
        events.push({ type: 'expired', playerId: m.id });
      }
    }
    const race = this.race;
    const startAt = race?.startAt ?? this.game?.startAt ?? null;
    if (this.phase === 'countdown' && startAt !== null && now >= startAt) {
      this.phase = 'racing';
      events.push({ type: 'racing' });
    }
    if (this.phase === 'racing' && this.game) {
      for (const e of this.game.tick(now, (id) => this.member(id)?.connected === true)) {
        if (e === 'over') {
          this.phase = 'results';
          events.push({ type: 'results' });
        } else events.push({ type: e });
      }
    }
    if (this.phase === 'racing' && race) {
      const racing = [...race.racers.values()].filter((r) => r.status === 'racing');
      // A dropped player never blocks the end: only connected racers are waited for.
      const waiting = racing.filter((r) => this.member(r.id)?.connected);
      const timeUp = (race.deadlineAt !== null && now >= race.deadlineAt) || now >= race.startAt + MAX_RACE_MS;
      if (waiting.length === 0 || timeUp) {
        for (const r of racing) r.status = this.has(r.id) ? 'dnf' : 'left';
        this.phase = 'results';
        events.push({ type: 'results' });
      }
    }
    return events;
  }

  private racerViews(now: number): (RacerView & { accuracy: number | null })[] {
    const race = this.race;
    if (!race) return [];
    return standings([...race.racers.values()]).map((r) => ({
      id: r.id,
      name: r.name,
      lane: r.lane,
      chars: r.chars,
      wpm: r.wpm ?? Math.round(speed(r.chars, Math.min(now, race.startAt + MAX_RACE_MS) - race.startAt) * 10) / 10,
      status: r.status,
      rank: r.rank,
      durationMs: r.durationMs,
      accuracy: r.accuracy,
    }));
  }

  /** Live state of the race (countdown or racing), sent 10 times per second. */
  raceState(now: number): RaceStatePayload | null {
    const race = this.race;
    if (!race || (this.phase !== 'countdown' && this.phase !== 'racing')) return null;
    return {
      raceId: race.raceId,
      serverNow: now,
      length: race.length,
      startAt: race.startAt,
      deadlineAt: race.deadlineAt,
      // The accuracy is only revealed with the results.
      racers: this.racerViews(now).map((r) => ({ id: r.id, name: r.name, lane: r.lane, chars: r.chars, wpm: r.wpm, status: r.status, rank: r.rank, durationMs: r.durationMs })),
    };
  }

  countdown(): { raceId: string; itemId: string; length: number; startAtServerMs: number } | null {
    const race = this.race;
    if (!race) return null;
    return { raceId: race.raceId, itemId: race.itemId, length: race.length, startAtServerMs: race.startAt };
  }

  results(now: number): RaceResultsPayload | null {
    const race = this.race;
    if (!race || this.phase !== 'results') return null;
    const results: RaceResult[] = this.racerViews(now);
    return { raceId: race.raceId, itemId: race.itemId, length: race.length, results };
  }
}

/** All the rooms of a server, and which room each player is in. */
export class Lobby {
  private rooms = new Map<string, Room>();
  private roomOfPlayer = new Map<string, string>();
  private readonly deps: RoomDeps;
  private readonly maxRooms: number;

  constructor(deps: RoomDeps, maxRooms = MAX_ROOMS) {
    this.deps = deps;
    this.maxRooms = maxRooms;
  }

  list(): RoomSummary[] {
    return [...this.rooms.values()].map((r) => r.summary());
  }

  room(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  roomOf(playerId: string): Room | undefined {
    const id = this.roomOfPlayer.get(playerId);
    return id ? this.rooms.get(id) : undefined;
  }

  create(playerId: string, playerName: string, roomName: string, config: RoomConfig): { ok: true; room: Room } | { ok: false; code: ErrorCode } {
    if (this.roomOfPlayer.has(playerId)) return { ok: false, code: 'already_in_room' };
    if (this.rooms.size >= this.maxRooms) return { ok: false, code: 'too_many_rooms' };
    const room = new Room(this.deps.newId('room'), roomName, config, this.deps);
    room.join(playerId, playerName);
    this.rooms.set(room.id, room);
    this.roomOfPlayer.set(playerId, room.id);
    return { ok: true, room };
  }

  join(playerId: string, playerName: string, roomId: string): { ok: true; room: Room } | { ok: false; code: ErrorCode } {
    if (this.roomOfPlayer.has(playerId)) return { ok: false, code: 'already_in_room' };
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, code: 'room_not_found' };
    const r = room.join(playerId, playerName);
    if (!r.ok) return r;
    this.roomOfPlayer.set(playerId, room.id);
    return { ok: true, room };
  }

  /** Removes the player from their room; returns the room (still open) or undefined. */
  leave(playerId: string): Room | undefined {
    const room = this.roomOf(playerId);
    this.roomOfPlayer.delete(playerId);
    if (!room) return undefined;
    room.leave(playerId);
    if (room.size === 0) {
      this.rooms.delete(room.id);
      return undefined;
    }
    return room;
  }

  /** Ticks every room; returns the rooms that changed and their events. Empty rooms are closed. */
  tick(now: number): { room: Room; events: RoomEvent[] }[] {
    const out: { room: Room; events: RoomEvent[] }[] = [];
    for (const room of [...this.rooms.values()]) {
      const events = room.tick(now);
      for (const e of events) if (e.type === 'expired') this.roomOfPlayer.delete(e.playerId);
      if (room.size === 0) this.rooms.delete(room.id);
      if (events.length) out.push({ room, events });
    }
    return out;
  }
}
