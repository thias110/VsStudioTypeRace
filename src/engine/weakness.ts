// "Mes points faibles": scores shortcuts and snippets from the saved sessions so the
// drills can favour what the user gets wrong. Pure: no DOM, no storage.
import type { Shortcut, TypingItem } from '../data/schema.ts';
import { missedSymbols, perShortcut, shortcutResults, typingResults } from '../stats/aggregate.ts';
import type { SessionResult } from '../storage/repository.ts';
import { shuffle } from './session.ts';

/** Share of a "points faibles" session taken from the weak shortcuts; the rest is random recall. */
export const WEAK_SHARE = 0.7;

export interface ShortcutWeakness {
  shortcutId: string;
  attempts: number;
  misses: number;
  /** misses / attempts. */
  errorRate: number;
  /** Average time of the correct answers (0 if never right). */
  averageCorrectMs: number;
  /** 0 when answered right at a normal speed; higher is weaker. */
  score: number;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Every practised shortcut with its score, weakest first. Score = error rate + half of the
 * slowness, where slowness is how much slower than the user's median time the shortcut is
 * (0 at or under the median, capped at 1 for twice the median or more).
 */
export function scoreShortcuts(sessions: readonly SessionResult[]): ShortcutWeakness[] {
  const rows = perShortcut(shortcutResults(sessions));
  const typical = median(rows.map((r) => r.averageCorrectMs).filter((ms) => ms > 0));
  return rows
    .map((r) => {
      const errorRate = r.misses / r.attempts;
      const slowness = typical > 0 && r.averageCorrectMs > 0 ? Math.min(1, Math.max(0, r.averageCorrectMs / typical - 1)) : 0;
      return { ...r, errorRate, score: errorRate + 0.5 * slowness };
    })
    .sort((a, b) => b.score - a.score || b.attempts - a.attempts || a.shortcutId.localeCompare(b.shortcutId));
}

/** Only the shortcuts that need work (score above zero), weakest first. */
export function weakShortcuts(sessions: readonly SessionResult[]): ShortcutWeakness[] {
  return scoreShortcuts(sessions).filter((w) => w.score > 0);
}

export interface WeakQueue {
  queue: Shortcut[];
  /** How many come from the weak points (the others are random recall). */
  weakCount: number;
}

/**
 * A session of `length` shortcuts from `pool`: about 70 % of the weakest ones of the pool,
 * the rest drawn at random. With no weak point in the pool, everything is random.
 */
export function buildWeakQueue(
  pool: readonly Shortcut[],
  weak: readonly ShortcutWeakness[],
  length: number,
  random: () => number = Math.random,
): WeakQueue {
  const byId = new Map(pool.map((s) => [s.id, s]));
  const weakInPool = weak.map((w) => byId.get(w.shortcutId)).filter((s): s is Shortcut => s !== undefined);
  const size = Math.min(length, pool.length);
  const weakCount = Math.min(weakInPool.length, Math.round(size * WEAK_SHARE));
  const chosen = weakInPool.slice(0, weakCount);
  const taken = new Set(chosen.map((s) => s.id));
  const recall = shuffle(pool.filter((s) => !taken.has(s.id)), random).slice(0, size - weakCount);
  return { queue: shuffle([...chosen, ...recall], random), weakCount };
}

/** Share of all typing mistakes made on each character (sums to 1; empty without mistakes). */
export function missedCharWeights(sessions: readonly SessionResult[]): Map<string, number> {
  const rows = missedSymbols(typingResults(sessions), Number.POSITIVE_INFINITY);
  const total = rows.reduce((s, r) => s + r.count, 0);
  return new Map(total ? rows.map((r) => [r.key, r.count / total]) : []);
}

/** How rich a text is in the characters the user misses: average weight per character. */
export function missedCharDensity(code: string, weights: ReadonlyMap<string, number>): number {
  if (code.length === 0 || weights.size === 0) return 0;
  let sum = 0;
  for (const ch of code) sum += weights.get(ch) ?? 0;
  return sum / code.length;
}

/** The richest item in missed characters weighs 1 + WEAK_BOOST; an item without any weighs 1. */
export const WEAK_BOOST = 4;

/** Draw weights for the items: all equal (1) without typing mistakes in the history. */
export function itemWeights(items: readonly TypingItem[], weights: ReadonlyMap<string, number>): number[] {
  const densities = items.map((i) => missedCharDensity(i.code, weights));
  const max = Math.max(0, ...densities);
  return densities.map((d) => (max > 0 ? 1 + (WEAK_BOOST * d) / max : 1));
}

/** Random pick proportional to the weights (null for an empty list). */
export function weightedPick<T>(items: readonly T[], weights: readonly number[], random: () => number = Math.random): T | null {
  if (items.length === 0) return null;
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (total <= 0) return items[Math.floor(random() * items.length)];
  let r = random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r < 0) return items[i];
  }
  return items[items.length - 1];
}
