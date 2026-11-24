// Exam mode: a timed session (3 or 5 minutes) of snippets / command lines typed one after the
// other, or of 15 mixed shortcuts in a row, with a pass/fail verdict. Pure: the clock is the
// `now` given to every function (performance.now() in the app, any number in the tests).

export type ExamKind = 'code' | 'commands' | 'shortcuts';
export type ExamMinutes = 3 | 5;

export const EXAM_MINUTES: readonly ExamMinutes[] = [3, 5];
/** Typing exams (code, commands) pass at 90 % accuracy or more. */
export const TYPING_PASS_ACCURACY = 0.9;
/** Shortcut exams pass at 80 % of right answers or more (out of the planned questions). */
export const SHORTCUT_PASS_RATE = 0.8;
export const SHORTCUT_EXAM_LENGTH = 15;

/** One snippet or command line of a typing exam (the last one may be unfinished when time is up). */
export interface ExamTypingItem {
  itemId: string;
  finished: boolean;
  /** Characters of the correct prefix typed (all of them when finished). */
  typedChars: number;
  chars: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  durationMs: number;
}

/** One question of a shortcut exam. */
export interface ExamShortcutItem {
  shortcutId: string;
  correct: boolean;
  timeMs: number;
}

export type ExamPhase = 'ready' | 'running' | 'finished';
export type ExamEnd = 'time' | 'completed' | 'quit';

export interface ExamState {
  kind: ExamKind;
  durationMs: number;
  /** Questions planned (shortcut exams); 0 for typing exams, which go on until the time is up. */
  planned: number;
  phase: ExamPhase;
  startedAt: number | null;
  endedAt: number | null;
  end: ExamEnd | null;
  typing: ExamTypingItem[];
  shortcuts: ExamShortcutItem[];
}

export function createExam(kind: ExamKind, durationMs: number, planned = kind === 'shortcuts' ? SHORTCUT_EXAM_LENGTH : 0): ExamState {
  if (!(durationMs > 0)) throw new Error('Durée d\'examen invalide');
  return { kind, durationMs, planned, phase: 'ready', startedAt: null, endedAt: null, end: null, typing: [], shortcuts: [] };
}

export function minutesToMs(minutes: ExamMinutes): number {
  return minutes * 60_000;
}

export function startExam(state: ExamState, now: number): ExamState {
  if (state.phase !== 'ready') return state;
  return { ...state, phase: 'running', startedAt: now };
}

export function elapsedMs(state: ExamState, now: number): number {
  if (state.startedAt === null) return 0;
  return Math.min(state.durationMs, Math.max(0, (state.endedAt ?? now) - state.startedAt));
}

export function remainingMs(state: ExamState, now: number): number {
  return state.durationMs - elapsedMs(state, now);
}

export function finishExam(state: ExamState, now: number, end: ExamEnd): ExamState {
  if (state.phase !== 'running') return state;
  const endedAt = Math.min(now, (state.startedAt ?? now) + state.durationMs);
  return { ...state, phase: 'finished', endedAt, end };
}

/** Called by the clock (every few hundred ms): ends the exam once the time is up. */
export function tick(state: ExamState, now: number): ExamState {
  if (state.phase === 'running' && remainingMs(state, now) <= 0) return finishExam(state, now, 'time');
  return state;
}

/** A snippet / command finished (or cut by the time). Ignored outside a running typing exam. */
export function addTypingItem(state: ExamState, item: ExamTypingItem): ExamState {
  if (state.phase !== 'running' && !(state.phase === 'finished' && !item.finished)) return state;
  if (state.kind === 'shortcuts') return state;
  return { ...state, typing: [...state.typing, item] };
}

/** One shortcut answer; the exam ends when every planned question is answered. */
export function addShortcutAnswer(state: ExamState, answer: ExamShortcutItem, now: number): ExamState {
  if (state.phase !== 'running' || state.kind !== 'shortcuts') return state;
  const next = { ...state, shortcuts: [...state.shortcuts, answer] };
  return next.shortcuts.length >= next.planned ? finishExam(next, now, 'completed') : next;
}

export interface ExamVerdict {
  passed: boolean;
  /** Accuracy (typing) or share of right answers (shortcuts), from 0 to 1. */
  score: number;
  threshold: number;
  /** Typing: snippets finished. Shortcuts: right answers. */
  done: number;
  /** Typing: snippets started. Shortcuts: questions planned (unanswered ones count as wrong). */
  total: number;
  /** Typing only: words per minute over the whole exam (correct characters / 5 / minutes). */
  wpm: number;
}

export function examVerdict(state: ExamState): ExamVerdict {
  if (state.kind === 'shortcuts') {
    const right = state.shortcuts.filter((a) => a.correct).length;
    const total = Math.max(state.planned, state.shortcuts.length);
    const score = total ? right / total : 0;
    return { passed: total > 0 && score >= SHORTCUT_PASS_RATE, score, threshold: SHORTCUT_PASS_RATE, done: right, total, wpm: 0 };
  }
  const keys = state.typing.reduce((n, i) => n + i.totalKeystrokes, 0);
  const right = state.typing.reduce((n, i) => n + i.correctKeystrokes, 0);
  const chars = state.typing.reduce((n, i) => n + i.typedChars, 0);
  const score = keys ? right / keys : 0;
  const minutes = (state.startedAt !== null && state.endedAt !== null ? state.endedAt - state.startedAt : state.durationMs) / 60_000;
  return {
    passed: keys > 0 && score >= TYPING_PASS_ACCURACY,
    score,
    threshold: TYPING_PASS_ACCURACY,
    done: state.typing.filter((i) => i.finished).length,
    total: state.typing.length,
    wpm: minutes > 0 ? chars / 5 / minutes : 0,
  };
}

// ----- countdown -----

/** "4:05": minutes and seconds left, rounded up (0:00 only when the time is really up). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Moments read out to screen readers: every full minute, then 30 and 10 seconds before the end. */
export const ANNOUNCE_AT_MS = [240_000, 180_000, 120_000, 60_000, 30_000, 10_000];

/**
 * The announcement due now, or null. `lastMs`: the moment last announced (null at the start).
 * Only the latest crossed moment is returned, so a late tick never reads out several at once.
 */
export function dueAnnouncement(remaining: number, lastMs: number | null, durationMs: number): number | null {
  const crossed = ANNOUNCE_AT_MS.filter((at) => at < durationMs && remaining <= at && (lastMs === null || at < lastMs));
  return crossed.length ? Math.min(...crossed) : null;
}

/** "Il reste 2 minutes." / "Il reste 30 secondes." */
export function spokenRemaining(at: number): string {
  if (at >= 60_000) {
    const m = Math.round(at / 60_000);
    return `Il reste ${m} minute${m > 1 ? 's' : ''}.`;
  }
  return `Il reste ${Math.round(at / 1000)} secondes.`;
}

/** A clock running `factor` times faster than `base` (development only: try a whole exam quickly). */
export function acceleratedClock(base: () => number, factor: number): () => number {
  const origin = base();
  return () => origin + (base() - origin) * factor;
}
