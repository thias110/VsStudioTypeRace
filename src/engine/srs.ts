// Spaced repetition with 5 Leitner boxes, for shortcuts and commands (not code snippets).
// Pure: no DOM, no storage, the day is always passed in ('YYYY-MM-DD' local, see day.ts).
//
// Rules
// - A card starts in box 1. Box b is due again INTERVALS[b - 1] days after its last review.
// - Right AND fast: up one box (5 is the top). Right but slow: same box. Wrong: back to box 1.
// - A card answered before it is due is not promoted (no early credit); a mistake still sends it
//   back to box 1. This makes a second application of the same answer harmless.
// - A right answer always schedules the card for tomorrow at the earliest: box 1 (interval 0)
//   only stays due today after a mistake, so the queue can empty itself in one sitting.
import { COMMAND_MODULES } from '../data/schema.ts';
import type { SessionResult } from '../storage/repository.ts';
import { addDays, isDayKey, localDayKey } from './day.ts';

export type SrsKind = 'shortcut' | 'command';
export type Box = 1 | 2 | 3 | 4 | 5;
export type Grade = 'fast' | 'slow' | 'wrong';

/** Days before a card of box 1…5 is due again. */
export const INTERVALS: readonly number[] = [0, 1, 3, 7, 16];
export const MAX_BOX: Box = 5;
/** Largest daily review queue. */
export const QUEUE_CAP = 20;
/** New cards introduced per day at most (reviews come first). */
export const NEW_PER_DAY = 10;

/** A right shortcut answer is "fast" under these times (recognition reads 4 choices first). */
export const FAST_MS = { real: 3000, recognition: 5000 } as const;
/** A command counts as right from this accuracy, and as fast from this speed. */
export const COMMAND_MIN_ACCURACY = 0.9;
export const COMMAND_FAST_WPM = 25;

export interface SrsCard {
  box: Box;
  /** Day from which the card is due. */
  due: string;
  /** Day of the first answer (to count the new cards of the day). */
  firstSeen: string;
  /** Day of the last answer. */
  lastSeen: string;
  reviews: number;
  /** Times a mistake sent the card back to box 1 from a higher box. */
  lapses: number;
}

export interface SrsState {
  version: 1;
  /** Key: `shortcut:<id>` or `command:<id>`. */
  cards: Record<string, SrsCard>;
}

export function emptySrs(): SrsState {
  return { version: 1, cards: {} };
}

export function cardKey(kind: SrsKind, id: string): string {
  return `${kind}:${id}`;
}

/** Kind and catalogue id of a key, or null for anything else. */
export function parseCardKey(key: string): { kind: SrsKind; id: string } | null {
  const m = /^(shortcut|command):(.+)$/.exec(key);
  return m ? { kind: m[1] as SrsKind, id: m[2] } : null;
}

export function gradeShortcut(correct: boolean, timeMs: number, mode: 'real' | 'recognition'): Grade {
  if (!correct) return 'wrong';
  return timeMs <= FAST_MS[mode] ? 'fast' : 'slow';
}

export function gradeCommand(accuracy: number, wpm: number): Grade {
  if (accuracy < COMMAND_MIN_ACCURACY) return 'wrong';
  return wpm >= COMMAND_FAST_WPM ? 'fast' : 'slow';
}

export function isDue(card: SrsCard | undefined, today: string): boolean {
  return card !== undefined && card.due <= today;
}

/** The card after one answer given on `today` (a new card when `card` is undefined). */
export function nextCard(card: SrsCard | undefined, grade: Grade, today: string): SrsCard {
  if (card && card.due > today && grade !== 'wrong') {
    // Not due yet: no promotion, the date of the next review does not move.
    return { ...card, lastSeen: today, reviews: card.reviews + 1 };
  }
  const from: Box = card?.box ?? 1;
  const box: Box = grade === 'wrong' ? 1 : grade === 'fast' ? (Math.min(MAX_BOX, from + 1) as Box) : from;
  const interval = grade === 'wrong' ? 0 : Math.max(1, INTERVALS[box - 1]);
  return {
    box,
    due: addDays(today, interval),
    firstSeen: card?.firstSeen ?? today,
    lastSeen: today,
    reviews: (card?.reviews ?? 0) + 1,
    lapses: (card?.lapses ?? 0) + (grade === 'wrong' && card && card.box > 1 ? 1 : 0),
  };
}

export interface SrsAnswer {
  key: string;
  grade: Grade;
  day: string;
}

/** New state with one answer applied (the input state is not modified). */
export function applyAnswer(state: SrsState, answer: SrsAnswer): SrsState {
  return { ...state, cards: { ...state.cards, [answer.key]: nextCard(state.cards[answer.key], answer.grade, answer.day) } };
}

export function applyAnswers(state: SrsState, answers: readonly SrsAnswer[]): SrsState {
  const cards = { ...state.cards };
  for (const a of answers) cards[a.key] = nextCard(cards[a.key], a.grade, a.day);
  return { ...state, cards };
}

/**
 * The SRS answers contained in a saved session: every shortcut attempt, and command lines
 * (Git, bash, PowerShell) typed to the end. Code snippets are not reviewed.
 * `offsetMinutes`: the time zone used to find the local day (the browser's by default).
 */
export function sessionAnswers(session: SessionResult, offsetMinutes?: number): SrsAnswer[] {
  const date = new Date(session.date);
  if (Number.isNaN(date.getTime())) return [];
  const day = localDayKey(date, offsetMinutes ?? date.getTimezoneOffset());
  if (session.kind === 'shortcuts') {
    return session.attempts.map((a) => ({ key: cardKey('shortcut', a.shortcutId), grade: gradeShortcut(a.correct, a.timeMs, a.mode), day }));
  }
  if (!(COMMAND_MODULES as readonly string[]).includes(session.language)) return [];
  return [{ key: cardKey('command', session.itemId), grade: gradeCommand(session.accuracy, session.wpm), day }];
}

/** Replays the whole history (oldest first): the starting state when nothing is stored yet. */
export function srsFromHistory(sessions: readonly SessionResult[], offsetMinutes?: number): SrsState {
  const sorted = [...sessions].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  return applyAnswers(emptySrs(), sorted.flatMap((s) => sessionAnswers(s, offsetMinutes)));
}

export interface QueueEntry {
  key: string;
  isNew: boolean;
  /** Current box (1 for a new card). */
  box: Box;
}

export interface DailyQueue {
  entries: QueueEntry[];
  /** Due cards in the pool (may exceed what the queue holds). */
  dueCount: number;
  /** New cards in the queue. */
  newCount: number;
  /** Reviews (already seen cards) in the queue. */
  reviewCount: number;
}

/**
 * Today's queue for a pool of cards (`candidates`, in the order new cards should come):
 * the due cards first, lowest box and oldest due date first, then new cards, at most
 * `NEW_PER_DAY` per day (minus those already started today), `QUEUE_CAP` cards in all.
 * Stored cards whose key is not in the pool (removed from the catalogue) are ignored.
 */
export function dailyQueue(
  state: SrsState,
  candidates: readonly string[],
  today: string,
  cap: number = QUEUE_CAP,
  newPerDay: number = NEW_PER_DAY,
): DailyQueue {
  const pool = [...new Set(candidates)];
  const due = pool
    .filter((k) => isDue(state.cards[k], today))
    .sort((a, b) => {
      const ca = state.cards[a];
      const cb = state.cards[b];
      return ca.box - cb.box || ca.due.localeCompare(cb.due) || pool.indexOf(a) - pool.indexOf(b);
    });
  const startedToday = Object.values(state.cards).filter((c) => c.firstSeen === today).length;
  const reviews = due.slice(0, cap);
  const room = Math.max(0, Math.min(cap - reviews.length, newPerDay - startedToday));
  const fresh = pool.filter((k) => state.cards[k] === undefined).slice(0, room);
  return {
    entries: [
      ...reviews.map((key) => ({ key, isNew: false, box: state.cards[key].box })),
      ...fresh.map((key) => ({ key, isNew: true, box: 1 as Box })),
    ],
    dueCount: due.length,
    newCount: fresh.length,
    reviewCount: reviews.length,
  };
}

/** Cards of the pool in each box (index 0 = box 1), and the cards never seen. */
export function boxCounts(state: SrsState, candidates: readonly string[]): { boxes: number[]; unseen: number } {
  const boxes = [0, 0, 0, 0, 0];
  let unseen = 0;
  for (const k of new Set(candidates)) {
    const c = state.cards[k];
    if (c) boxes[c.box - 1]++;
    else unseen++;
  }
  return { boxes, unseen };
}

function isCount(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0;
}

function parseCard(x: unknown): SrsCard | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const c = x as Record<string, unknown>;
  if (!(typeof c.box === 'number' && Number.isInteger(c.box) && c.box >= 1 && c.box <= MAX_BOX)) return null;
  if (!isDayKey(c.due) || !isDayKey(c.firstSeen) || !isDayKey(c.lastSeen)) return null;
  if (!isCount(c.reviews) || !isCount(c.lapses)) return null;
  return { box: c.box as Box, due: c.due, firstSeen: c.firstSeen, lastSeen: c.lastSeen, reviews: c.reviews, lapses: c.lapses };
}

/**
 * Validates what the storage gave back. Null when the value is not an SRS state at all (the
 * caller then rebuilds it from the history); otherwise the malformed cards are dropped one by one.
 */
export function parseSrs(x: unknown): SrsState | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (o.version !== 1 || typeof o.cards !== 'object' || o.cards === null || Array.isArray(o.cards)) return null;
  const cards: Record<string, SrsCard> = {};
  for (const [key, value] of Object.entries(o.cards as Record<string, unknown>)) {
    const card = parseCard(value);
    if (card && parseCardKey(key)) cards[key] = card;
  }
  return { version: 1, cards };
}
