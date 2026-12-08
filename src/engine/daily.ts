// "Aujourd'hui": daily goal, streak of days and the challenge of the day. Pure: no DOM, no
// storage; the day is a local 'YYYY-MM-DD' key (see day.ts) and the time zone can be injected.
import { SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { SessionResult } from '../storage/repository.ts';
import { addDays, localDayKey } from './day.ts';

// ----- goal -----

/** Goal of the day: this many code snippets OR this many shortcut answers. */
export interface DailyGoal {
  snippets: number;
  shortcuts: number;
}

export const DEFAULT_GOAL: DailyGoal = { snippets: 5, shortcuts: 20 };
export const GOAL_BOUNDS: Record<keyof DailyGoal, readonly [number, number]> = { snippets: [1, 50], shortcuts: [5, 200] };

/** A whole number within the bounds, or undefined for anything else. */
export function boundedGoalValue(field: keyof DailyGoal, x: unknown): number | undefined {
  const [min, max] = GOAL_BOUNDS[field];
  return typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : undefined;
}

/** The goal with the defaults for missing or out-of-bounds values. */
export function resolveGoal(partial: Partial<Record<keyof DailyGoal, unknown>> | undefined): DailyGoal {
  return {
    snippets: boundedGoalValue('snippets', partial?.snippets) ?? DEFAULT_GOAL.snippets,
    shortcuts: boundedGoalValue('shortcuts', partial?.shortcuts) ?? DEFAULT_GOAL.shortcuts,
  };
}

/** Clamps what the user types in a goal field (rounded, kept within the bounds). */
export function clampGoalValue(field: keyof DailyGoal, x: number): number {
  const [min, max] = GOAL_BOUNDS[field];
  if (!Number.isFinite(x)) return DEFAULT_GOAL[field];
  return Math.min(max, Math.max(min, Math.round(x)));
}

// ----- days of the sessions -----

/** Local day of a session (null when its date is unreadable). */
export function sessionDay(session: SessionResult, offsetMinutes?: number): string | null {
  const date = new Date(session.date);
  if (Number.isNaN(date.getTime())) return null;
  return localDayKey(date, offsetMinutes ?? date.getTimezoneOffset());
}

function isSnippetSession(s: SessionResult): boolean {
  return s.kind === 'typing' && (SNIPPET_LANGUAGES as readonly string[]).includes(s.language);
}

export interface DailyProgress {
  /** Code snippets finished today (command lines do not count). */
  snippets: number;
  /** Shortcut answers given today (free practice, tutorials, reviews). */
  shortcuts: number;
  /** Progress toward the closest of the two goals, from 0 to 1. */
  ratio: number;
  reached: boolean;
}

export function dailyProgress(sessions: readonly SessionResult[], today: string, goal: DailyGoal, offsetMinutes?: number): DailyProgress {
  let snippets = 0;
  let shortcuts = 0;
  for (const s of sessions) {
    if (sessionDay(s, offsetMinutes) !== today) continue;
    if (isSnippetSession(s)) snippets++;
    else if (s.kind === 'shortcuts') shortcuts += s.attempts.length;
  }
  const ratio = Math.min(1, Math.max(snippets / goal.snippets, shortcuts / goal.shortcuts));
  return { snippets, shortcuts, ratio, reached: ratio >= 1 };
}

export interface Streak {
  /** Consecutive days with at least one session, ending today (or yesterday while today is still open). */
  current: number;
  /** Longest run ever. */
  best: number;
  /** A session was already done today. */
  activeToday: boolean;
}

/**
 * Streak of days with at least one session. A streak ending yesterday is still running: the
 * day is not over, so it is not counted as broken before a whole day without any session.
 */
export function streak(sessions: readonly SessionResult[], today: string, offsetMinutes?: number): Streak {
  const days = new Set<string>();
  for (const s of sessions) {
    const d = sessionDay(s, offsetMinutes);
    if (d !== null && d <= today) days.add(d);
  }
  return dayStreak(days, today);
}

/** Streak of a set of day keys (same rule as `streak`; days after `today` are ignored). */
export function dayStreak(dayKeys: Iterable<string>, today: string): Streak {
  const days = new Set([...dayKeys].filter((d) => d <= today));
  const activeToday = days.has(today);
  let current = 0;
  for (let d = activeToday ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) current++;
  let best = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue; // not the start of a run
    let n = 0;
    for (let x = d; days.has(x); x = addDays(x, 1)) n++;
    best = Math.max(best, n);
  }
  return { current, best, activeToday };
}

// ----- challenge of the day -----

/** 32-bit FNV-1a hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32: a small deterministic generator, values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same sequence for the same day (and salt), on every machine. */
export function seededRandom(day: string, salt: string): () => number {
  return mulberry32(hashString(`${day}|${salt}`));
}

interface Identified {
  id: string;
}

/** `count` distinct items drawn with `random`; the catalogue order does not matter (sorted by id). */
function draw<T extends Identified>(items: readonly T[], count: number, random: () => number): T[] {
  const pool = [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: T[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return out;
}

/** Snippet of the day: a short or medium one (1 to 12 lines) when there is any. */
export function pickDailySnippet<T extends Identified & { difficulty: number }>(day: string, snippets: readonly T[]): T | null {
  const short = snippets.filter((s) => s.difficulty <= 2);
  return draw(short.length ? short : snippets, 1, seededRandom(day, 'code'))[0] ?? null;
}

export function pickDailyCommand<T extends Identified>(day: string, commands: readonly T[]): T | null {
  return draw(commands, 1, seededRandom(day, 'commands'))[0] ?? null;
}

export const DAILY_SHORTCUTS = 5;

/** The 5 shortcuts of the day for an IDE. */
export function pickDailyShortcuts<T extends Identified>(day: string, shortcuts: readonly T[], ide: string): T[] {
  return draw(shortcuts, DAILY_SHORTCUTS, seededRandom(day, `shortcuts:${ide}`));
}

export interface ChallengeStatus {
  snippet: boolean;
  command: boolean;
  shortcuts: boolean;
  done: boolean;
}

/**
 * What is done of the challenge of `day`: the snippet and the command count once typed to the
 * end that day; the shortcuts once a "défi du jour" session (dailyKey) was finished that day,
 * or once each of them was answered right that day anyway.
 */
export function challengeStatus(
  day: string,
  challenge: { snippetId: string | null; commandId: string | null; shortcutIds: readonly string[] },
  sessions: readonly SessionResult[],
  offsetMinutes?: number,
): ChallengeStatus {
  const ofDay = sessions.filter((s) => sessionDay(s, offsetMinutes) === day);
  const typed = new Set(ofDay.flatMap((s) => (s.kind === 'typing' ? [s.itemId] : [])));
  const rightShortcuts = new Set(ofDay.flatMap((s) => (s.kind === 'shortcuts' ? s.attempts.filter((a) => a.correct).map((a) => a.shortcutId) : [])));
  const snippet = challenge.snippetId !== null && typed.has(challenge.snippetId);
  const command = challenge.commandId !== null && typed.has(challenge.commandId);
  const shortcuts =
    challenge.shortcutIds.length > 0 &&
    (ofDay.some((s) => s.kind === 'shortcuts' && s.dailyKey === day) || challenge.shortcutIds.every((id) => rightShortcuts.has(id)));
  return { snippet, command, shortcuts, done: snippet && command && shortcuts };
}

// ----- quiz challenge of the day -----

export const DAILY_QUIZ_QUESTIONS = 10;

/**
 * The quiz of the day: one category (among those with enough questions) and 10 of its
 * questions, the same on every machine for the same day.
 */
export function pickDailyQuiz<C extends Identified & { questions: readonly Identified[] }>(
  day: string,
  categories: readonly C[],
): { category: C; questions: C['questions'][number][] } | null {
  const random = seededRandom(day, 'quiz');
  const eligible = categories.filter((c) => c.questions.length >= DAILY_QUIZ_QUESTIONS);
  const category = draw(eligible, 1, random)[0];
  if (!category) return null;
  return { category, questions: draw(category.questions, DAILY_QUIZ_QUESTIONS, random) };
}

/** Streak of days on which the quiz of the day was played (results tagged with their day). */
export function quizStreak(results: readonly { daily?: string }[], today: string): Streak {
  return dayStreak(results.flatMap((r) => (r.daily ? [r.daily] : [])), today);
}
