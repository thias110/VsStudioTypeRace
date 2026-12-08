// Multiplayer protocol (LAN races), shared by the browser client and the Node server.
// Pure: no DOM, no network. Every message is JSON `{ v: 2, type, payload }`; anything
// that does not match exactly one of the shapes below is rejected (strict validation).
// Run directly by Node (server/), so only erasable TypeScript syntax here.
// Version 2: a room plays either a race or a quiz (`QuizConfig`), with the quiz:* messages.
import { COMMAND_MODULES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import { JOKER_IDS, QUIZ_COUNTS, TYPED_ANSWER_MAX_LENGTH, isJokerId, isQuizModeId } from '../engine/quiz.ts';
import type { JokerId, QuizModeId } from '../engine/quiz.ts';

export const PROTOCOL_VERSION = 2;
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
/** Most questions in one quiz game (20 asked × 2 in Marathon). */
export const MAX_QUIZ_QUESTIONS = 40;
/** Most options of a multiple-choice question. */
export const MAX_QUIZ_OPTIONS = 6;
const QUIZ_QUESTION_MAX_LENGTH = 300;
const QUIZ_OPTION_MAX_LENGTH = 150;
const QUIZ_CODE_MAX_LENGTH = 1200;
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

/** A quiz instead of a race: category (or mix), number of questions, mode. */
export interface QuizConfig {
  game: 'quiz';
  /** A quiz category id, 'mix' or 'mix-cfpt'; the server checks it has questions at the start. */
  category: string;
  count: number;
  mode: QuizModeId;
}

export const DEFAULT_QUIZ_CONFIG: QuizConfig = { game: 'quiz', category: 'mix', count: 10, mode: 'classic' };

/** What a room plays: a race (no `game` key, as in version 1) or a quiz. */
export type RoomConfig = RaceConfig | QuizConfig;

export function isQuizConfig(c: RoomConfig): c is QuizConfig {
  return 'game' in c && c.game === 'quiz';
}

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
  config: RoomConfig;
  players: PlayerView[];
  /** Current or last race (or quiz game). */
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
  config: RoomConfig;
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

// ----- quiz -----

/** A player of a quiz game, as everyone sees them. */
export interface QuizPlayerView {
  id: string;
  name: string;
  lane: number;
  score: number;
  /** Right answers so far. */
  correct: number;
  bestStreak: number;
  /** Out (Mort subite). */
  eliminated: boolean;
  /** Left the room during the game. */
  left: boolean;
  /** Jokers this player can still use. */
  jokers: JokerId[];
}

/** One question, without its answer (sent at the reveal only). */
export interface QuizQuestionPayload {
  gameId: string;
  /** 0-based. */
  index: number;
  total: number;
  /** Question id: the category and the source are looked up in the same catalogue as the server's. */
  id: string;
  question: string;
  code: string;
  kind: 'choice' | 'typed';
  /** Display order; empty for a typed answer. */
  options: string[];
  /** Server time the question appeared, and the time allowed (without the +5 s joker). */
  startedAt: number;
  limitMs: number;
  players: QuizPlayerView[];
  /** Players who have already answered (what they answered stays hidden). */
  answered: string[];
}

/** What a joker did, for the player who used it only. */
export interface QuizJokerPayload {
  gameId: string;
  index: number;
  joker: JokerId;
  /** Options removed (50/50, Indice on a multiple choice). */
  removed: number[];
  /** Indice on a typed answer: first letter then dots. */
  hint: string | null;
  letters: number;
  /** +5 s. */
  extraMs: number;
}

/** The answer of one player to the question just revealed. */
export interface QuizTurnView {
  id: string;
  answered: boolean;
  correct: boolean;
  points: number;
  /** Option picked, or text typed (null: none). */
  choice: number | null;
  text: string | null;
  doubled: boolean;
  eliminatedNow: boolean;
}

export interface QuizRevealPayload {
  gameId: string;
  index: number;
  total: number;
  /** Multiple choice: index of the right option; typed: the expected answer. */
  correctIndex: number | null;
  display: string | null;
  turns: QuizTurnView[];
  players: QuizPlayerView[];
  /** Server time of the next question (or of the end). */
  nextAt: number;
  last: boolean;
}

export interface QuizEndPayload {
  gameId: string;
  /** Questions asked. */
  asked: number;
  standings: (QuizPlayerView & { rank: number })[];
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
  | 'unknown_player'
  | 'not_playing'
  | 'too_late'
  | 'joker_used';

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
  not_playing: 'Tu ne joues pas cette question.',
  too_late: 'Trop tard : le temps de cette question est écoulé.',
  joker_used: 'Ce joker est déjà utilisé (ou ne sert pas pour cette question).',
};

// ----- messages -----

export interface ClientPayloads {
  hello: { name: string; token?: string };
  'time:ping': { clientSentAt: number };
  'room:list': Record<string, never>;
  'room:create': { name: string; config: RoomConfig };
  'room:join': { roomId: string };
  'room:leave': Record<string, never>;
  'room:config': { config: RoomConfig };
  /** Gives the host role to another player of the room. */
  'room:host': { playerId: string };
  'player:ready': { ready: boolean };
  'race:start': Record<string, never>;
  'race:progress': { raceId: string; chars: number };
  'race:finish': { raceId: string; durationMs: number; wpm: number; accuracy: number };
  'race:rematch': Record<string, never>;
  /** One answer per question: an option index or a text. */
  'quiz:answer': { gameId: string; index: number; choice: number } | { gameId: string; index: number; text: string };
  'quiz:joker': { gameId: string; index: number; joker: JokerId };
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
  /** A quiz game starts at `startAtServerMs` (countdown, like a race). */
  'quiz:start': { gameId: string; total: number; startAtServerMs: number };
  'quiz:question': QuizQuestionPayload;
  'quiz:answered': { gameId: string; index: number; answered: string[] };
  'quiz:joker_result': QuizJokerPayload;
  'quiz:reveal': QuizRevealPayload;
  'quiz:end': QuizEndPayload;
  error: { code: ErrorCode; message: string };
}

export type ClientType = keyof ClientPayloads;
export type ServerType = keyof ServerPayloads;
export type ClientMessage = { [K in ClientType]: { v: 2; type: K; payload: ClientPayloads[K] } }[ClientType];
export type ServerMessage = { [K in ServerType]: { v: 2; type: K; payload: ServerPayloads[K] } }[ServerType];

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

/** Quiz category ids: lower case, digits and dashes (the server checks it exists at the start). */
const QUIZ_CATEGORY_RE = /^[a-z0-9][a-z0-9-]{0,29}$/;

export function isQuizConfigShape(x: unknown): x is QuizConfig {
  return (
    isObject(x) &&
    hasKeys(x, ['game', 'category', 'count', 'mode']) &&
    x.game === 'quiz' &&
    typeof x.category === 'string' && QUIZ_CATEGORY_RE.test(x.category) &&
    (QUIZ_COUNTS as readonly unknown[]).includes(x.count) &&
    isQuizModeId(x.mode)
  );
}

export function isRoomConfig(x: unknown): x is RoomConfig {
  return isRaceConfig(x) || isQuizConfigShape(x);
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
  'room:create': (p) => hasKeys(p, ['name', 'config']) && sanitizeName(p.name, ROOM_NAME_MAX_LENGTH) !== null && isRoomConfig(p.config),
  'room:join': (p) => hasKeys(p, ['roomId']) && isId(p.roomId),
  'room:leave': isEmpty,
  'room:config': (p) => hasKeys(p, ['config']) && isRoomConfig(p.config),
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
  'quiz:answer': (p) =>
    isId(p.gameId) &&
    isInt(p.index, 0, MAX_QUIZ_QUESTIONS - 1) &&
    (hasKeys(p, ['gameId', 'index', 'choice'])
      ? isInt(p.choice, 0, MAX_QUIZ_OPTIONS - 1)
      : hasKeys(p, ['gameId', 'index', 'text']) && typeof p.text === 'string' && p.text.trim().length > 0 && [...p.text].length <= TYPED_ANSWER_MAX_LENGTH),
  'quiz:joker': (p) => hasKeys(p, ['gameId', 'index', 'joker']) && isId(p.gameId) && isInt(p.index, 0, MAX_QUIZ_QUESTIONS - 1) && isJokerId(p.joker),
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
  return { ok: true, message: { v: PROTOCOL_VERSION, type, payload } as ClientMessage };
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
    isRoomConfig(x.config) &&
    Array.isArray(x.players) && x.players.length <= MAX_PLAYERS_PER_ROOM && x.players.every(isPlayerView) &&
    isNullable(x.raceId, isId) &&
    isNullable(x.itemId, isId) &&
    isNullable(x.startAt, isFiniteNumber)
  );
}

function isRoomSummary(x: unknown): x is RoomSummary {
  return isObject(x) && isId(x.id) && isNameString(x.name, ROOM_NAME_MAX_LENGTH) && PHASES.includes(x.phase) && isInt(x.players, 0, MAX_PLAYERS_PER_ROOM) && isInt(x.maxPlayers, 1, MAX_PLAYERS_PER_ROOM) && isRoomConfig(x.config);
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

function isText(x: unknown, max: number, allowEmpty = false): x is string {
  return typeof x === 'string' && x.length <= max && (allowEmpty || x.length > 0);
}

function isIdList(x: unknown): x is string[] {
  return Array.isArray(x) && x.length <= MAX_PLAYERS_PER_ROOM && x.every((v) => isId(v));
}

function isQuizPlayerView(x: unknown): x is QuizPlayerView {
  return (
    isObject(x) &&
    isId(x.id) &&
    isNameString(x.name, NAME_MAX_LENGTH) &&
    isInt(x.lane, 0, MAX_PLAYERS_PER_ROOM - 1) &&
    isInt(x.score, 0, 1_000_000) &&
    isInt(x.correct, 0, MAX_QUIZ_QUESTIONS) &&
    isInt(x.bestStreak, 0, MAX_QUIZ_QUESTIONS) &&
    typeof x.eliminated === 'boolean' &&
    typeof x.left === 'boolean' &&
    Array.isArray(x.jokers) && x.jokers.length <= JOKER_IDS.length && x.jokers.every(isJokerId)
  );
}

function isQuizPlayers(x: unknown): x is QuizPlayerView[] {
  return Array.isArray(x) && x.length <= MAX_PLAYERS_PER_ROOM && x.every(isQuizPlayerView);
}

function isQuizTurnView(x: unknown): x is QuizTurnView {
  return (
    isObject(x) &&
    isId(x.id) &&
    typeof x.answered === 'boolean' &&
    typeof x.correct === 'boolean' &&
    isInt(x.points, 0, 100_000) &&
    isNullable(x.choice, (v): v is number => isInt(v, 0, MAX_QUIZ_OPTIONS - 1)) &&
    isNullable(x.text, (v): v is string => isText(v, TYPED_ANSWER_MAX_LENGTH * 2)) &&
    typeof x.doubled === 'boolean' &&
    typeof x.eliminatedNow === 'boolean'
  );
}

const QUESTION_KINDS: readonly unknown[] = ['choice', 'typed'];

function isQuizQuestionPayload(p: Obj): boolean {
  return (
    isId(p.gameId) &&
    isInt(p.total, 1, MAX_QUIZ_QUESTIONS) &&
    isInt(p.index, 0, (p.total as number) - 1) &&
    isId(p.id) &&
    isText(p.question, QUIZ_QUESTION_MAX_LENGTH) &&
    isText(p.code, QUIZ_CODE_MAX_LENGTH, true) &&
    QUESTION_KINDS.includes(p.kind) &&
    Array.isArray(p.options) && p.options.length <= MAX_QUIZ_OPTIONS && p.options.every((o) => isText(o, QUIZ_OPTION_MAX_LENGTH)) &&
    (p.kind === 'choice' ? p.options.length >= 2 : p.options.length === 0) &&
    isFiniteNumber(p.startedAt) &&
    isInt(p.limitMs, 1, 120_000) &&
    isQuizPlayers(p.players) &&
    isIdList(p.answered)
  );
}

const SERVER_VALIDATORS: { [K in ServerType]: (p: Obj) => boolean } = {
  welcome: (p) => isId(p.playerId) && isId(p.token, TOKEN_MAX_LENGTH) && isFiniteNumber(p.serverNow) && typeof p.resumed === 'boolean',
  'time:pong': (p) => isFiniteNumber(p.clientSentAt) && isFiniteNumber(p.serverNow),
  'room:list_result': (p) => Array.isArray(p.rooms) && p.rooms.length <= MAX_ROOMS && p.rooms.every(isRoomSummary),
  'room:snapshot': (p) => (p.room === null || isRoomView(p.room)) && isId(p.you),
  'race:countdown': (p) => isId(p.raceId) && isId(p.itemId) && isInt(p.length, 1, 100_000) && isFiniteNumber(p.startAtServerMs),
  'race:state': (p) => isId(p.raceId) && isFiniteNumber(p.serverNow) && isInt(p.length, 1, 100_000) && isFiniteNumber(p.startAt) && isNullable(p.deadlineAt, isFiniteNumber) && Array.isArray(p.racers) && p.racers.length <= MAX_PLAYERS_PER_ROOM && p.racers.every(isRacerView),
  'race:results': (p) => isId(p.raceId) && isId(p.itemId) && isInt(p.length, 1, 100_000) && Array.isArray(p.results) && p.results.length <= MAX_PLAYERS_PER_ROOM && p.results.every(isRaceResult),
  'quiz:start': (p) => isId(p.gameId) && isInt(p.total, 1, MAX_QUIZ_QUESTIONS) && isFiniteNumber(p.startAtServerMs),
  'quiz:question': isQuizQuestionPayload,
  'quiz:answered': (p) => isId(p.gameId) && isInt(p.index, 0, MAX_QUIZ_QUESTIONS - 1) && isIdList(p.answered),
  'quiz:joker_result': (p) =>
    isId(p.gameId) &&
    isInt(p.index, 0, MAX_QUIZ_QUESTIONS - 1) &&
    isJokerId(p.joker) &&
    Array.isArray(p.removed) && p.removed.length < MAX_QUIZ_OPTIONS && p.removed.every((i) => isInt(i, 0, MAX_QUIZ_OPTIONS - 1)) &&
    isNullable(p.hint, (v): v is string => isText(v, QUIZ_OPTION_MAX_LENGTH)) &&
    isInt(p.letters, 0, QUIZ_OPTION_MAX_LENGTH) &&
    isInt(p.extraMs, 0, 60_000),
  'quiz:reveal': (p) =>
    isId(p.gameId) &&
    isInt(p.total, 1, MAX_QUIZ_QUESTIONS) &&
    isInt(p.index, 0, (p.total as number) - 1) &&
    isNullable(p.correctIndex, (v): v is number => isInt(v, 0, MAX_QUIZ_OPTIONS - 1)) &&
    isNullable(p.display, (v): v is string => isText(v, QUIZ_OPTION_MAX_LENGTH)) &&
    Array.isArray(p.turns) && p.turns.length <= MAX_PLAYERS_PER_ROOM && p.turns.every(isQuizTurnView) &&
    isQuizPlayers(p.players) &&
    isFiniteNumber(p.nextAt) &&
    typeof p.last === 'boolean',
  'quiz:end': (p) =>
    isId(p.gameId) &&
    isInt(p.asked, 0, MAX_QUIZ_QUESTIONS) &&
    Array.isArray(p.standings) && p.standings.length <= MAX_PLAYERS_PER_ROOM &&
    p.standings.every((s) => isQuizPlayerView(s) && isInt((s as unknown as Obj).rank, 1, MAX_PLAYERS_PER_ROOM)),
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
  return { ok: true, message: { v: PROTOCOL_VERSION, type, payload: data.payload } as ServerMessage };
}

/** "1er", "2e"… */
export function ordinal(rank: number): string {
  return rank === 1 ? '1er' : `${rank}e`;
}
