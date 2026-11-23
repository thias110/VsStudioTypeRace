// Tutorial lessons: which shortcuts are drilled for real, and when a lesson counts as passed.
import type { Shortcut, Tutorial } from '../data/schema.ts';
import { canPracticeForReal } from './session.ts';
import type { ShortcutMode } from './session.ts';

/** A lesson is passed with at least 80 % of correct answers in one drill. */
export const PASS_RATE = 0.8;

/** Each shortcut of a lesson is pressed for real when the browser allows it, otherwise recognised among 4. */
export function modeFor(s: Shortcut): ShortcutMode {
  return canPracticeForReal(s) ? 'real' : 'recognition';
}

/** The shortcuts of a lesson, in lesson order, skipping ids that no longer exist. */
export function lessonShortcuts(tutorial: Tutorial, all: readonly Shortcut[]): Shortcut[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  return tutorial.steps.map((step) => byId.get(step.shortcut)).filter((s): s is Shortcut => s !== undefined);
}

/** The part of a saved session this module needs (keeps the engine free of storage types). */
export interface LessonRun {
  tutorialId?: string;
  attempts: readonly { correct: boolean }[];
}

export interface LessonStatus {
  runs: number;
  /** Best success rate over all runs, null if never practised. */
  bestRate: number | null;
  passed: boolean;
}

export function lessonStatus(runs: readonly LessonRun[], tutorialId: string): LessonStatus {
  const rates = runs
    .filter((r) => r.tutorialId === tutorialId && r.attempts.length > 0)
    .map((r) => r.attempts.filter((a) => a.correct).length / r.attempts.length);
  const bestRate = rates.length ? Math.max(...rates) : null;
  return { runs: rates.length, bestRate, passed: bestRate !== null && bestRate >= PASS_RATE };
}

/** First lesson not passed yet, in order; null when all are passed. */
export function nextLesson(tutorials: readonly Tutorial[], runs: readonly LessonRun[]): Tutorial | null {
  return tutorials.find((t) => !lessonStatus(runs, t.id).passed) ?? null;
}
