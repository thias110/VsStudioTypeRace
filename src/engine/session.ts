// Shortcut sessions: a queue of shortcuts, one attempt each, timed.
// Two modes share this logic: "real" (press the keys) and "recognition" (pick among 4).
import { isLayoutSensitive, shortcutSteps } from '../data/schema.ts';
import type { Shortcut } from '../data/schema.ts';
import { sameCombo } from './keys.ts';

export type ShortcutMode = 'real' | 'recognition';

export interface ShortcutAttempt {
  shortcutId: string;
  mode: ShortcutMode;
  correct: boolean;
  /** Time from the prompt to the answer, in milliseconds. */
  timeMs: number;
  /** What the user pressed or chose, for the feedback screen. */
  answer: string;
}

/** Real typing is only offered when the browser lets the page see the keys and the key is not layout-dependent. */
export function canPracticeForReal(s: Shortcut): boolean {
  return s.browserCapturable && !isLayoutSensitive(s);
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type PressResult = 'ignored' | 'next-step' | 'correct' | 'wrong';

/** Real mode: tracks the steps of the current shortcut (two for a chord like Ctrl+K Ctrl+C). */
export class ShortcutPrompt {
  readonly shortcut: Shortcut;
  readonly shownAt: number;
  private step = 0;
  private pressed: string[][] = [];

  constructor(shortcut: Shortcut, shownAt: number) {
    this.shortcut = shortcut;
    this.shownAt = shownAt;
  }

  get stepIndex(): number {
    return this.step;
  }

  get pressedSteps(): string[][] {
    return this.pressed.map((s) => [...s]);
  }

  press(combo: string[] | null): PressResult {
    if (combo === null) return 'ignored';
    const steps = shortcutSteps(this.shortcut);
    if (this.step >= steps.length) return 'ignored';
    this.pressed.push(combo);
    if (!sameCombo(combo, steps[this.step])) {
      this.step = steps.length;
      return 'wrong';
    }
    this.step++;
    return this.step === steps.length ? 'correct' : 'next-step';
  }
}

/**
 * Recognition mode: the right answer plus 3 distractors, preferably from the same
 * category, never two identical labels.
 */
export function recognitionChoices(
  target: Shortcut,
  pool: readonly Shortcut[],
  label: (s: Shortcut) => string,
  random: () => number = Math.random,
): Shortcut[] {
  const seen = new Set([label(target)]);
  const others = pool.filter((s) => s.id !== target.id);
  const ordered = [
    ...shuffle(others.filter((s) => s.category === target.category), random),
    ...shuffle(others.filter((s) => s.category !== target.category), random),
  ];
  const picked: Shortcut[] = [];
  for (const s of ordered) {
    if (picked.length === 3) break;
    const l = label(s);
    if (seen.has(l)) continue;
    seen.add(l);
    picked.push(s);
  }
  return shuffle([target, ...picked], random);
}

export interface ShortcutSessionSummary {
  attempts: number;
  correct: number;
  successRate: number;
  /** Average answer time of the correct attempts, in ms (0 if none). */
  averageCorrectMs: number;
}

export function summarizeAttempts(attempts: readonly ShortcutAttempt[]): ShortcutSessionSummary {
  const correct = attempts.filter((a) => a.correct);
  const avg = correct.length === 0 ? 0 : correct.reduce((s, a) => s + a.timeMs, 0) / correct.length;
  return {
    attempts: attempts.length,
    correct: correct.length,
    successRate: attempts.length === 0 ? 0 : correct.length / attempts.length,
    averageCorrectMs: avg,
  };
}
