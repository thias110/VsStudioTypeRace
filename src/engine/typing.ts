// Typing engine: compares what the user types against the expected text.
// TypeRacer behaviour: a mistake turns the text red and must be erased with
// Backspace before the user can go on. No DOM, no storage: fully unit-testable.
import { accuracy, wpm } from './metrics.ts';

/** How many characters can be typed past the first mistake before input is ignored. */
export const MAX_ERROR_RUN = 8;
export const TAB_WIDTH = 4;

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

export class TypingSession {
  readonly target: string;
  private typed = '';
  private errorIndex = -1;
  private totalKeystrokes = 0;
  private correctKeystrokes = 0;
  private errorsByChar: Record<string, number> = {};
  private startedAt: number | null = null;
  private finishedAt: number | null = null;

  constructor(target: string) {
    if (target === '') throw new Error('Le texte à taper est vide');
    this.target = target;
  }

  get finished(): boolean {
    return this.finishedAt !== null;
  }

  /** Feeds one or more typed characters (a paste is never routed here). */
  type(text: string, now: number): void {
    for (const ch of text) this.typeChar(ch, now);
  }

  /** Too many characters typed past the first mistake: the user has to erase. */
  get blocked(): boolean {
    return this.errorIndex !== -1 && this.typed.length - this.errorIndex >= MAX_ERROR_RUN;
  }

  private typeChar(ch: string, now: number): void {
    if (this.finished) return;
    if (this.blocked) return;
    if (this.typed.length >= this.target.length) return;

    this.startedAt ??= now;
    this.totalKeystrokes++;
    const pos = this.typed.length;
    const expected = this.target[pos];

    if (this.errorIndex === -1 && ch === expected) {
      this.correctKeystrokes++;
    } else if (this.errorIndex === -1) {
      this.errorIndex = pos;
      this.errorsByChar[expected] = (this.errorsByChar[expected] ?? 0) + 1;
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
