// Multiplayer protocol (LAN races), shared by the browser client and the Node server.
// Pure: no DOM, no network. Every message is JSON `{ v: 1, type, payload }`; anything
// that does not match exactly one of the shapes below is rejected (strict validation).
// Run directly by Node (server/), so only erasable TypeScript syntax here.
import { COMMAND_MODULES, SNIPPET_LANGUAGES } from '../data/schema.ts';

export const PROTOCOL_VERSION = 1;
/** Largest accepted message, in bytes (the server closes the socket above it). */
export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_PLAYERS_PER_ROOM = 6;
export const MAX_ROOMS = 4;
/** Players needed to start a race. */
export const MIN_PLAYERS_TO_START = 2;
export const COUNTDOWN_MS = 3000;
/** Once the first player has finished, the others have this long to finish. */
export const FINISH_GRACE_MS = 45_000;
/** A race nobody finishes ends anyway after this long. */
export const MAX_RACE_MS = 10 * 60_000;
/** Above this speed a run is not plausible (the world records are around 300 wpm on prose). */
export const MAX_WPM = 350;
/** Allowed gap between the duration measured by the client and the one seen by the server. */
export const DURATION_TOLERANCE_MS = 1500;
/** Progress messages: at most 10 per second. */
export const PROGRESS_INTERVAL_MS = 100;
/** The server sends the race state 10 times per second. */
export const STATE_INTERVAL_MS = 100;
/** A dropped player can come back with their token during this time. */
export const RESUME_WINDOW_MS = 15_000;
/** Messages per second allowed on one socket (token bucket). */
export const RATE_LIMIT_PER_SECOND = 20;
export const NAME_MAX_LENGTH = 20;
export const ROOM_NAME_MAX_LENGTH = 30;
const ID_MAX_LENGTH = 64;
const TOKEN_MAX_LENGTH = 64;

export type RaceFamily = 'code' | 'commands';
export type RaceDifficulty = 'all' | '1' | '2' | '3';

/** What will be typed: snippets or command lines, of one language/module or all of them. */
export interface RaceConfig {
  family: RaceFamily;
  /** 'all', or a snippet language (family 'code') or a command module (family 'commands'). */
  source: string;
  /** Only the snippets written like at school (tag `ecole`), when the selection has some. */
  schoolOnly: boolean;
  difficulty: RaceDifficulty;
}

export const DEFAULT_RACE_CONFIG: RaceConfig = { family: 'code', source: 'all', schoolOnly: true, difficulty: '1' };

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'results';

export interface PlayerView {
  id: string;
  name: string;
  ready: boolean;
  /** Arrived during a race: watches it, plays the next one. */
  spectator: boolean;
  /** False while the player is dropped (they may come back within RESUME_WINDOW_MS). */
  connected: boolean;
  /** Lane colour, 0 to MAX_PLAYERS_PER_ROOM - 1, stable while the player stays. */
  lane: number;
}

export interface RoomView {
  id: string;
  name: string;
  phase: RoomPhase;
  hostId: string;
  config: RaceConfig;
  players: PlayerView[];
  /** Current or last race. */
  raceId: string | null;
  itemId: string | null;
  /** Server time of the start (GO). */
  startAt: number | null;
}

export interface RoomSummary {
  id: string;
  name: string;
  phase: RoomPhase;
  players: number;
  maxPlayers: number;
  config: RaceConfig;
}

export type RacerStatus = 'racing' | 'finished' | 'dnf' | 'left';

export interface RacerView {
  id: string;
  name: string;
  lane: number;
  /** Correct characters typed. */
  chars: number;
  wpm: number;
  status: RacerStatus;
  /** Order of arrival (finished players only). */
  rank: number | null;
  /** Race time measured by the server, finished players only. */
  durationMs: number | null;
}

export interface RaceStatePayload {
  raceId: string;
  serverNow: number;
  length: number;
  startAt: number;
  /** Set once the first player has finished. */
  deadlineAt: number | null;
  racers: RacerView[];
}

export interface RaceResult extends RacerView {
  accuracy: number | null;
}

export interface RaceResultsPayload {
  raceId: string;
  itemId: string;
  length: number;
  results: RaceResult[];
}

export type ErrorCode =
  | 'bad_message'
  | 'bad_version'
  | 'rate_limited'
  | 'not_welcome'
  | 'bad_name'
  | 'server_full'
  | 'too_many_rooms'
  | 'room_not_found'
  | 'room_full'
  | 'not_in_room'
  | 'already_in_room'
  | 'not_host'
  | 'wrong_phase'
  | 'not_ready'
  | 'not_enough_players'
  | 'no_item'
  | 'not_racing'
  | 'too_early'
  | 'implausible'
  | 'unknown_player';

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  bad_message: 'Message invalide.',
  bad_version: 'Version du protocole différente : mets l\'application à jour sur ce poste.',
  rate_limited: 'Trop de messages : ralentis.',
  not_welcome: 'Présente-toi d\'abord (pseudo).',
  bad_name: 'Pseudo invalide : 1 à 20 caractères.',
  server_full: 'Le serveur est plein.',
  too_many_rooms: `Déjà ${MAX_ROOMS} salons ouverts : rejoins-en un.`,
  room_not_found: 'Ce salon n\'existe plus.',
  room_full: `Salon plein (${MAX_PLAYERS_PER_ROOM} joueurs au plus).`,
  not_in_room: 'Tu n\'es dans aucun salon.',
  already_in_room: 'Tu es déjà dans un salon.',
  not_host: 'Seul le maître du salon peut faire cela.',
  wrong_phase: 'Impossible pendant cette étape de la course.',
  not_ready: 'Tous les joueurs doivent être prêts.',
  not_enough_players: `Il faut au moins ${MIN_PLAYERS_TO_START} joueurs.`,
  no_item: 'Aucun texte ne correspond à ces réglages.',
  not_racing: 'Tu ne participes pas à cette course.',
  too_early: 'La course n\'a pas encore commencé.',
  implausible: 'Résultat refusé : il ne correspond pas au temps mesuré par le serveur.',
  unknown_player: 'Joueur inconnu.',
};

// ----- messages -----

export interface ClientPayloads {
  hello: { name: string; token?: string };
  'time:ping': { clientSentAt: number };
  'room:list': Record<string, never>;
  'room:create': { name: string; config: RaceConfig };
  'room:join': { roomId: string };
  'room:leave': Record<string, never>;
  'room:config': { config: RaceConfig };
  /** Gives the host role to another player of the room. */
  'room:host': { playerId: string };
  'player:ready': { ready: boolean };
  'race:start': Record<string, never>;
  'race:progress': { raceId: string; chars: number };
  'race:finish': { raceId: string; durationMs: number; wpm: number; accuracy: number };
  'race:rematch': Record<string, never>;
}

export interface ServerPayloads {
  welcome: { playerId: string; token: string; serverNow: number; resumed: boolean };
  'time:pong': { clientSentAt: number; serverNow: number };
  'room:list_result': { rooms: RoomSummary[] };
  /** `room` null: the player is in no room (after leaving). */
  'room:snapshot': { room: RoomView | null; you: string };
  'race:countdown': { raceId: string; itemId: string; length: number; startAtServerMs: number };
  'race:state': RaceStatePayload;
  'race:results': RaceResultsPayload;
  error: { code: ErrorCode; message: string };
}

export type ClientType = keyof ClientPayloads;
export type ServerType = keyof ServerPayloads;
export type ClientMessage = { [K in ClientType]: { v: 1; type: K; payload: ClientPayloads[K] } }[ClientType];
export type ServerMessage = { [K in ServerType]: { v: 1; type: K; payload: ServerPayloads[K] } }[ServerType];

export function encode<K extends ClientType>(type: K, payload: ClientPayloads[K]): string;
export function encode<K extends ServerType>(type: K, payload: ServerPayloads[K]): string;
export function encode(type: string, payload: unknown): string {
  return JSON.stringify({ v: PROTOCOL_VERSION, type, payload });
}

export type Parsed<T> = { ok: true; message: T } | { ok: false; code: ErrorCode };

// ----- validation helpers -----

type Obj = Record<string, unknown>;

function isObject(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Exactly these keys (optional ones may be missing), nothing else. */
function hasKeys(x: Obj, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(x);
  return required.every((k) => k in x) && keys.every((k) => required.includes(k) || optional.includes(k));
}

function isId(x: unknown, max = ID_MAX_LENGTH): x is string {
  return typeof x === 'string' && x.length > 0 && x.length <= max && /^[\w.:-]+$/.test(x);
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

function isInt(x: unknown, min: number, max: number): x is number {
  return Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
}

const FAMILIES: readonly unknown[] = ['code', 'commands'];
const DIFFICULTIES: readonly unknown[] = ['all', '1', '2', '3'];

/** Sources a race of this family can be about. */
export function familySources(family: RaceFamily): readonly string[] {
  return family === 'code' ? SNIPPET_LANGUAGES : COMMAND_MODULES;
}

export function isRaceConfig(x: unknown): x is RaceConfig {
  if (!isObject(x) || !hasKeys(x, ['family', 'source', 'schoolOnly', 'difficulty'])) return false;
  if (!FAMILIES.includes(x.family) || typeof x.schoolOnly !== 'boolean' || !DIFFICULTIES.includes(x.difficulty)) return false;
  return x.source === 'all' || familySources(x.family as RaceFamily).includes(x.source as string);
}

/**
 * The name as shown: control and invisible formatting characters (bidi overrides, zero
 * width…) removed, spaces collapsed, at most NAME_MAX_LENGTH characters. Null when empty.
 * It is always rendered with textContent, never as HTML.
 */
export function sanitizeName(raw: unknown, max = NAME_MAX_LENGTH): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const clean = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const chars = [...clean].slice(0, max).join('').trim();
  return chars ? chars : null;
}

function isEmpty(x: unknown): boolean {
  return isObject(x) && Object.keys(x).length === 0;
}

const CLIENT_VALIDATORS: { [K in ClientType]: (p: Obj) => boolean } = {
  hello: (p) => hasKeys(p, ['name'], ['token']) && sanitizeName(p.name) !== null && (p.token === undefined || isId(p.token, TOKEN_MAX_LENGTH)),
  'time:ping': (p) => hasKeys(p, ['clientSentAt']) && isFiniteNumber(p.clientSentAt),
  'room:list': isEmpty,
  'room:create': (p) => hasKeys(p, ['name', 'config']) && sanitizeName(p.name, ROOM_NAME_MAX_LENGTH) !== null && isRaceConfig(p.config),
  'room:join': (p) => hasKeys(p, ['roomId']) && isId(p.roomId),
  'room:leave': isEmpty,
  'room:config': (p) => hasKeys(p, ['config']) && isRaceConfig(p.config),
  'room:host': (p) => hasKeys(p, ['playerId']) && isId(p.playerId),
  'player:ready': (p) => hasKeys(p, ['ready']) && typeof p.ready === 'boolean',
  'race:start': isEmpty,
  'race:progress': (p) => hasKeys(p, ['raceId', 'chars']) && isId(p.raceId) && isInt(p.chars, 0, 100_000),
  'race:finish': (p) =>
    hasKeys(p, ['raceId', 'durationMs', 'wpm', 'accuracy']) &&
    isId(p.raceId) &&
    isFiniteNumber(p.durationMs) && p.durationMs > 0 && p.durationMs <= MAX_RACE_MS &&
    isFiniteNumber(p.wpm) && p.wpm >= 0 && p.wpm <= 10_000 &&
    isFiniteNumber(p.accuracy) && p.accuracy >= 0 && p.accuracy <= 1,
  'race:rematch': isEmpty,
};

/** Size of a text message in bytes (UTF-8), as the socket counts it. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Parses and validates a message from a client. Never throws. */
export function parseClientMessage(raw: string): Parsed<ClientMessage> {
  if (typeof raw !== 'string' || byteLength(raw) > MAX_PAYLOAD_BYTES) return { ok: false, code: 'bad_message' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'bad_message' };
  }
  if (!isObject(data) || !hasKeys(data, ['v', 'type', 'payload'])) return { ok: false, code: 'bad_message' };
  if (data.v !== PROTOCOL_VERSION) return { ok: false, code: 'bad_version' };
  const type = data.type;
  if (typeof type !== 'string' || !Object.hasOwn(CLIENT_VALIDATORS, type)) return { ok: false, code: 'bad_message' };
  const payload = data.payload;
  if (!isObject(payload) || !CLIENT_VALIDATORS[type as ClientType](payload)) return { ok: false, code: 'bad_message' };
  return { ok: true, message: { v: 1, type, payload } as ClientMessage };
}

// ----- server messages (checked by the client: a wrong server must not break the page) -----

const PHASES: readonly unknown[] = ['lobby', 'countdown', 'racing', 'results'];
const STATUSES: readonly unknown[] = ['racing', 'finished', 'dnf', 'left'];

function isNameString(x: unknown, max: number): boolean {
  return typeof x === 'string' && x.length > 0 && [...x].length <= max;
}

function isNullable<T>(x: unknown, ok: (v: unknown) => v is T): boolean {
  return x === null || ok(x);
}

function isPlayerView(x: unknown): x is PlayerView {
  return isObject(x) && isId(x.id) && isNameString(x.name, NAME_MAX_LENGTH) && typeof x.ready === 'boolean' && typeof x.spectator === 'boolean' && typeof x.connected === 'boolean' && isInt(x.lane, 0, MAX_PLAYERS_PER_ROOM - 1);
}

function isRoomView(x: unknown): x is RoomView {
  return (
    isObject(x) &&
    isId(x.id) &&
    isNameString(x.name, ROOM_NAME_MAX_LENGTH) &&
    PHASES.includes(x.phase) &&
    isId(x.hostId) &&
    isRaceConfig(x.config) &&
    Array.isArray(x.players) && x.players.length <= MAX_PLAYERS_PER_ROOM && x.players.every(isPlayerView) &&
    isNullable(x.raceId, isId) &&
    isNullable(x.itemId, isId) &&
    isNullable(x.startAt, isFiniteNumber)
  );
}

function isRoomSummary(x: unknown): x is RoomSummary {
  return isObject(x) && isId(x.id) && isNameString(x.name, ROOM_NAME_MAX_LENGTH) && PHASES.includes(x.phase) && isInt(x.players, 0, MAX_PLAYERS_PER_ROOM) && isInt(x.maxPlayers, 1, MAX_PLAYERS_PER_ROOM) && isRaceConfig(x.config);
}

function isRacerView(x: unknown): x is RacerView {
  return (
    isObject(x) &&
    isId(x.id) &&
    isNameString(x.name, NAME_MAX_LENGTH) &&
    isInt(x.lane, 0, MAX_PLAYERS_PER_ROOM - 1) &&
    isInt(x.chars, 0, 100_000) &&
    isFiniteNumber(x.wpm) &&
    STATUSES.includes(x.status) &&
    isNullable(x.rank, (v): v is number => isInt(v, 1, MAX_PLAYERS_PER_ROOM)) &&
    isNullable(x.durationMs, isFiniteNumber)
  );
}

function isRaceResult(x: unknown): x is RaceResult {
  return isRacerView(x) && isNullable((x as unknown as Obj).accuracy, isFiniteNumber);
}

const SERVER_VALIDATORS: { [K in ServerType]: (p: Obj) => boolean } = {
  welcome: (p) => isId(p.playerId) && isId(p.token, TOKEN_MAX_LENGTH) && isFiniteNumber(p.serverNow) && typeof p.resumed === 'boolean',
  'time:pong': (p) => isFiniteNumber(p.clientSentAt) && isFiniteNumber(p.serverNow),
  'room:list_result': (p) => Array.isArray(p.rooms) && p.rooms.length <= MAX_ROOMS && p.rooms.every(isRoomSummary),
  'room:snapshot': (p) => (p.room === null || isRoomView(p.room)) && isId(p.you),
  'race:countdown': (p) => isId(p.raceId) && isId(p.itemId) && isInt(p.length, 1, 100_000) && isFiniteNumber(p.startAtServerMs),
  'race:state': (p) => isId(p.raceId) && isFiniteNumber(p.serverNow) && isInt(p.length, 1, 100_000) && isFiniteNumber(p.startAt) && isNullable(p.deadlineAt, isFiniteNumber) && Array.isArray(p.racers) && p.racers.length <= MAX_PLAYERS_PER_ROOM && p.racers.every(isRacerView),
  'race:results': (p) => isId(p.raceId) && isId(p.itemId) && isInt(p.length, 1, 100_000) && Array.isArray(p.results) && p.results.length <= MAX_PLAYERS_PER_ROOM && p.results.every(isRaceResult),
  error: (p) => typeof p.code === 'string' && Object.hasOwn(ERROR_MESSAGES, p.code) && typeof p.message === 'string' && p.message.length <= 300,
};

/** Parses and checks a message from the server. Never throws. */
export function parseServerMessage(raw: unknown): Parsed<ServerMessage> {
  if (typeof raw !== 'string') return { ok: false, code: 'bad_message' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'bad_message' };
  }
  if (!isObject(data)) return { ok: false, code: 'bad_message' };
  if (data.v !== PROTOCOL_VERSION) return { ok: false, code: 'bad_version' };
  const type = data.type;
  if (typeof type !== 'string' || !Object.hasOwn(SERVER_VALIDATORS, type)) return { ok: false, code: 'bad_message' };
  if (!isObject(data.payload) || !SERVER_VALIDATORS[type as ServerType](data.payload)) return { ok: false, code: 'bad_message' };
  return { ok: true, message: { v: 1, type, payload: data.payload } as ServerMessage };
}

/** "1er", "2e"… */
export function ordinal(rank: number): string {
  return rank === 1 ? '1er' : `${rank}e`;
}
