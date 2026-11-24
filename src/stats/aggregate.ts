// Pure aggregations over saved sessions, used by the statistics page.
import { average } from '../engine/metrics.ts';
import type { SessionResult, ShortcutSessionResult, TypingSessionResult } from '../storage/repository.ts';

export function typingResults(sessions: readonly SessionResult[]): TypingSessionResult[] {
  return sessions.filter((s): s is TypingSessionResult => s.kind === 'typing');
}

export function shortcutResults(sessions: readonly SessionResult[]): ShortcutSessionResult[] {
  return sessions.filter((s): s is ShortcutSessionResult => s.kind === 'shortcuts');
}

export interface TypingOverview {
  sessions: number;
  averageWpmRecent: number;
  bestWpm: number;
  averageAccuracy: number;
}

export function typingOverview(results: readonly TypingSessionResult[], recent = 10): TypingOverview {
  return {
    sessions: results.length,
    averageWpmRecent: average(results.slice(-recent).map((r) => r.wpm)),
    bestWpm: results.reduce((best, r) => Math.max(best, r.wpm), 0),
    averageAccuracy: average(results.map((r) => r.accuracy)),
  };
}

export interface CountRow {
  key: string;
  count: number;
}

/** Characters most often mistyped, all typing sessions together. */
export function missedSymbols(results: readonly TypingSessionResult[], limit = 12): CountRow[] {
  const totals = new Map<string, number>();
  for (const r of results) {
    for (const [ch, n] of Object.entries(r.errorsByChar)) totals.set(ch, (totals.get(ch) ?? 0) + n);
  }
  return [...totals.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export interface LanguageRow {
  language: string;
  sessions: number;
  averageWpm: number;
  bestWpm: number;
  averageAccuracy: number;
}

export function byLanguage(results: readonly TypingSessionResult[]): LanguageRow[] {
  const groups = new Map<string, TypingSessionResult[]>();
  for (const r of results) groups.set(r.language, [...(groups.get(r.language) ?? []), r]);
  return [...groups.entries()]
    .map(([language, rs]) => ({
      language,
      sessions: rs.length,
      averageWpm: average(rs.map((r) => r.wpm)),
      bestWpm: Math.max(...rs.map((r) => r.wpm)),
      averageAccuracy: average(rs.map((r) => r.accuracy)),
    }))
    .sort((a, b) => b.sessions - a.sessions);
}

export interface ShortcutRow {
  shortcutId: string;
  attempts: number;
  misses: number;
  /** Average time of the correct answers, in ms (0 if never answered right). */
  averageCorrectMs: number;
}

export function perShortcut(results: readonly ShortcutSessionResult[]): ShortcutRow[] {
  const rows = new Map<string, { attempts: number; misses: number; times: number[] }>();
  for (const r of results) {
    for (const a of r.attempts) {
      const row = rows.get(a.shortcutId) ?? { attempts: 0, misses: 0, times: [] };
      row.attempts++;
      if (a.correct) row.times.push(a.timeMs);
      else row.misses++;
      rows.set(a.shortcutId, row);
    }
  }
  return [...rows.entries()].map(([shortcutId, r]) => ({
    shortcutId,
    attempts: r.attempts,
    misses: r.misses,
    averageCorrectMs: average(r.times),
  }));
}

export function mostMissedShortcuts(rows: readonly ShortcutRow[], limit = 10): ShortcutRow[] {
  return rows
    .filter((r) => r.misses > 0)
    .sort((a, b) => b.misses - a.misses || b.misses / b.attempts - a.misses / a.attempts)
    .slice(0, limit);
}

export function slowestShortcuts(rows: readonly ShortcutRow[], limit = 10): ShortcutRow[] {
  return rows
    .filter((r) => r.averageCorrectMs > 0)
    .sort((a, b) => b.averageCorrectMs - a.averageCorrectMs)
    .slice(0, limit);
}

export interface ShortcutOverview {
  sessions: number;
  attempts: number;
  successRate: number;
  averageCorrectMs: number;
}

export function shortcutOverview(results: readonly ShortcutSessionResult[]): ShortcutOverview {
  const attempts = results.flatMap((r) => r.attempts);
  const correct = attempts.filter((a) => a.correct);
  return {
    sessions: results.length,
    attempts: attempts.length,
    successRate: attempts.length ? correct.length / attempts.length : 0,
    averageCorrectMs: average(correct.map((a) => a.timeMs)),
  };
}

/** Average response time of each shortcut session (correct answers only), for the progress chart. */
export function shortcutSessionTimes(results: readonly ShortcutSessionResult[]): number[] {
  return results
    .map((r) => average(r.attempts.filter((a) => a.correct).map((a) => a.timeMs)))
    .filter((ms) => ms > 0);
}

export function movingAverage(values: readonly number[], window: number): number[] {
  return values.map((_, i) => average(values.slice(Math.max(0, i - window + 1), i + 1)));
}

/** Best run (highest speed) of each item, fastest first: the user's records. */
export function bestRuns(results: readonly TypingSessionResult[], limit = 5): TypingSessionResult[] {
  const best = new Map<string, TypingSessionResult>();
  for (const r of results) {
    const b = best.get(r.itemId);
    if (!b || r.wpm > b.wpm) best.set(r.itemId, r);
  }
  return [...best.values()].sort((a, b) => b.wpm - a.wpm).slice(0, limit);
}
