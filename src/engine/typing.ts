// Typing engine: compares what the user types against the expected text.
// TypeRacer behaviour: a mistake turns the text red and must be erased with
// Backspace before the user can go on. No DOM, no storage: fully unit-testable.
import { accuracy, wpm } from './metrics.ts';

/** How many characters can be typed past the first mistake before input is ignored. */
export const MAX_ERROR_RUN = 8;
export const TAB_WIDTH = 4;

// ----- typing log (TypeRacer's timed keystroke log, kept as compact aggregates) -----

/** A gap longer than this between two keys is a pause (thinking, another tab): not a transition. */
export const MAX_TRANSITION_MS = 3000;
/** At most this many bigrams are stored per session: the slowest ones are kept. */
export const MAX_STORED_BIGRAMS = 200;
/** Number of pace checkpoints: elapsed time at 10 %, 20 %… 100 % of the text. */
export const PACE_CHECKPOINTS = 10;

/** Total time and count of the transitions into the second character of a bigram ('->', '=>'…). */
export interface BigramTiming {
  totalMs: number;
  count: number;
}

export type BigramLog = Record<string, BigramTiming>;

/** Adds one measured transition; pauses longer than MAX_TRANSITION_MS (or negative gaps) are ignored. */
export function addTransition(log: BigramLog, bigram: string, ms: number): boolean {
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_TRANSITION_MS) return false;
  const row = log[bigram] ?? { totalMs: 0, count: 0 };
  log[bigram] = { totalMs: row.totalMs + ms, count: row.count + 1 };
  return true;
}

/** Keeps the `max` slowest bigrams (by average time), times rounded to the millisecond. */
export function limitBigrams(log: BigramLog, max = MAX_STORED_BIGRAMS): BigramLog {
  const rows = Object.entries(log)
    .filter(([, r]) => r.count > 0)
    .sort((a, b) => b[1].totalMs / b[1].count - a[1].totalMs / a[1].count || a[0].localeCompare(b[0]))
    .slice(0, max);
  return Object.fromEntries(rows.map(([k, r]) => [k, { totalMs: Math.round(r.totalMs), count: r.count }]));
}

/** Length of the correct prefix reached at checkpoint `i` (1 to `count`) of a text of `length` characters. */
export function checkpointLength(i: number, length: number, count = PACE_CHECKPOINTS): number {
  return Math.max(1, Math.min(length, Math.ceil((i * length) / count)));
}

/**
 * Elapsed time at each checkpoint, from `reachedAt` (moment each correct-prefix length was first
 * reached, index 1 to length). Null when a checkpoint was never reached.
 */
export function paceCheckpoints(reachedAt: readonly (number | undefined)[], length: number, startedAt: number, count = PACE_CHECKPOINTS): number[] | null {
  const out: number[] = [];
  for (let i = 1; i <= count; i++) {
    const t = reachedAt[checkpointLength(i, length, count)];
    if (t === undefined) return null;
    // Never decreasing, even if a prefix was erased and retyped.
    out.push(Math.max(out.at(-1) ?? 0, Math.round(t - startedAt)));
  }
  return out;
}

export interface TypingSnapshot {
  target: string;
  typed: string;
  /** Index of the first wrong character, or -1 when everything typed so far is right. */
  errorIndex: number;
  /** Length of the correct prefix (where the cursor would be without the mistake). */
  correctLength: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  /** Mistakes counted against the expected character (first divergence only). */
  errorsByChar: Record<string, number>;
  startedAt: number | null;
  finishedAt: number | null;
  finished: boolean;
  /** True when MAX_ERROR_RUN characters follow the mistake: input is ignored until Backspace. */
  blocked: boolean;
}

/** What is stored of the keystroke log: aggregates only, never every key. */
export interface TypingLog {
  slowBigrams: BigramLog;
  /** Null until the whole text is typed. */
  paceCheckpointsMs: number[] | null;
}

export class TypingSession {
  readonly target: string;
  private typed = '';
  private errorIndex = -1;
  private totalKeystrokes = 0;
  private correctKeystrokes = 0;
  private errorsByChar: Record<string, number> = {};
  private startedAt: number | null = null;
  private finishedAt: number | null = null;
  /** Last correct key, when nothing (mistake, Backspace) happened since: the start of the next transition. */
  private lastCorrect: { pos: number; at: number } | null = null;
  private bigrams: BigramLog = {};
  /** reachedAt[n]: when the correct prefix first reached n characters. */
  private reachedAt: (number | undefined)[] = [];

  constructor(target: string) {
    if (target === '') throw new Error('Le texte à taper est vide');
    this.target = target;
  }

  get finished(): boolean {
    return this.finishedAt !== null;
  }

  /** Feeds one or more typed characters (a paste is never routed here). */
  type(text: string, now: number): void {
    // Only the first character of a batch (Tab, a composed character) has a measurable gap.
    let first = true;
    for (const ch of text) {
      this.typeChar(ch, now, first);
      first = false;
    }
  }

  /**
   * Starts the clock at `now` instead of at the first key (a race starts at GO for everyone:
   * the reaction time counts). Ignored once the clock runs.
   */
  startClock(now: number): void {
    this.startedAt ??= now;
  }

  /** Too many characters typed past the first mistake: the user has to erase. */
  get blocked(): boolean {
    return this.errorIndex !== -1 && this.typed.length - this.errorIndex >= MAX_ERROR_RUN;
  }

  private typeChar(ch: string, now: number, measured: boolean): void {
    if (this.finished) return;
    if (this.blocked) return;
    if (this.typed.length >= this.target.length) return;

    this.startedAt ??= now;
    this.totalKeystrokes++;
    const pos = this.typed.length;
    const expected = this.target[pos];

    if (this.errorIndex === -1 && ch === expected) {
      this.correctKeystrokes++;
      const prev = this.lastCorrect;
      if (measured && prev && prev.pos === pos - 1) addTransition(this.bigrams, this.target[pos - 1] + expected, now - prev.at);
      this.lastCorrect = { pos, at: now };
      this.reachedAt[pos + 1] ??= now;
    } else {
      this.lastCorrect = null;
      if (this.errorIndex === -1) {
        this.errorIndex = pos;
        this.errorsByChar[expected] = (this.errorsByChar[expected] ?? 0) + 1;
      }
    }
    this.typed += ch;

    if (this.errorIndex === -1 && this.typed.length === this.target.length) {
      this.finishedAt = now;
    }
  }

  /**
   * Tab key: types the spaces expected at the cursor (up to TAB_WIDTH), like an
   * editor would. If no space is expected, types TAB_WIDTH spaces, which is a mistake.
   */
  tab(now: number): void {
    let count = 0;
    if (this.errorIndex === -1) {
      const pos = this.typed.length;
      while (count < TAB_WIDTH && this.target[pos + count] === ' ') count++;
    }
    this.type(' '.repeat(count || TAB_WIDTH), now);
  }

  backspace(): void {
    if (this.finished || this.typed.length === 0) return;
    this.typed = this.typed.slice(0, -1);
    this.lastCorrect = null;
    if (this.errorIndex !== -1 && this.typed.length <= this.errorIndex) this.errorIndex = -1;
  }

  /** Ctrl+Backspace: erases back to the start of the current word (or the whitespace run). */
  backspaceWord(): void {
    if (this.finished || this.typed.length === 0) return;
    const isSpace = (c: string) => c === ' ' || c === '\n';
    let end = this.typed.length;
    while (end > 0 && isSpace(this.typed[end - 1])) end--;
    while (end > 0 && !isSpace(this.typed[end - 1])) end--;
    while (this.typed.length > end) this.backspace();
  }

  snapshot(): TypingSnapshot {
    return {
      target: this.target,
      typed: this.typed,
      errorIndex: this.errorIndex,
      correctLength: this.errorIndex === -1 ? this.typed.length : this.errorIndex,
      totalKeystrokes: this.totalKeystrokes,
      correctKeystrokes: this.correctKeystrokes,
      errorsByChar: { ...this.errorsByChar },
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      finished: this.finished,
      blocked: this.blocked,
    };
  }

  /** Slowest transitions and pace checkpoints of the run, ready to be stored. */
  log(): TypingLog {
    return {
      slowBigrams: limitBigrams(this.bigrams),
      paceCheckpointsMs: this.finished && this.startedAt !== null ? paceCheckpoints(this.reachedAt, this.target.length, this.startedAt) : null,
    };
  }

  elapsedMs(now: number): number {
    if (this.startedAt === null) return 0;
    return (this.finishedAt ?? now) - this.startedAt;
  }

  /** Live speed, counting only the correct prefix. Final speed once finished. */
  wpm(now: number): number {
    const s = this.snapshot();
    return wpm(s.correctLength, this.elapsedMs(now));
  }

  accuracy(): number {
    return accuracy(this.correctKeystrokes, this.totalKeystrokes);
  }
}
