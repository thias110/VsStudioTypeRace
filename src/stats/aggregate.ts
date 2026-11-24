// Pure aggregations over saved sessions, used by the statistics page.
import { COMMAND_MODULES, IDES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import { addDays } from '../engine/day.ts';
import { sessionDay } from '../engine/daily.ts';
import { average } from '../engine/metrics.ts';
import type { SrsState } from '../engine/srs.ts';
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

export interface TransitionRow {
  /** Two characters: the transition from the first to the second. */
  bigram: string;
  averageMs: number;
  count: number;
}

/**
 * Slowest transitions between two characters, all sessions with a typing log together.
 * Bigrams seen fewer than `minCount` times are left out (one slow key is not a habit).
 */
export function slowTransitions(results: readonly TypingSessionResult[], limit = 12, minCount = 3): TransitionRow[] {
  const totals = new Map<string, { totalMs: number; count: number }>();
  for (const r of results) {
    for (const [bigram, t] of Object.entries(r.slowBigrams ?? {})) {
      const row = totals.get(bigram) ?? { totalMs: 0, count: 0 };
      totals.set(bigram, { totalMs: row.totalMs + t.totalMs, count: row.count + t.count });
    }
  }
  return [...totals.entries()]
    .filter(([, r]) => r.count >= minCount)
    .map(([bigram, r]) => ({ bigram, averageMs: r.totalMs / r.count, count: r.count }))
    .sort((a, b) => b.averageMs - a.averageMs || b.count - a.count || a.bigram.localeCompare(b.bigram))
    .slice(0, limit);
}

/** True when at least one of the results has a typing log (sessions saved since it exists). */
export function hasTypingLog(results: readonly TypingSessionResult[]): boolean {
  return results.some((r) => r.slowBigrams !== undefined);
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

// ----- filters of the statistics page -----

/** What the page shows: everything, or one kind of practice. */
export type StatsScope = 'all' | 'code' | 'commands' | 'shortcuts';
/** Last 7 or 30 local days (today included), or the whole history. */
export type StatsPeriod = '7' | '30' | 'all';

export interface StatsFilter {
  scope: StatsScope;
  /** 'all', or within the scope: a snippet language, a command module or an IDE. */
  source: string;
  period: StatsPeriod;
  /**
   * Include the runs played in an exam. Off by default: under the clock the user types
   * differently, and an exam would weigh on the averages and the records.
   */
  exams: boolean;
  /** Include the LAN multiplayer races. Off by default, like the exams (racing others changes the pace). */
  multi: boolean;
}

export const DEFAULT_STATS_FILTER: StatsFilter = { scope: 'all', source: 'all', period: 'all', exams: false, multi: false };
export const STATS_SCOPES: readonly StatsScope[] = ['all', 'code', 'commands', 'shortcuts'];
export const STATS_PERIODS: readonly StatsPeriod[] = ['7', '30', 'all'];

/** The sources that can be picked within a scope. */
export function scopeSources(scope: StatsScope): readonly string[] {
  if (scope === 'code') return SNIPPET_LANGUAGES;
  if (scope === 'commands') return COMMAND_MODULES;
  if (scope === 'shortcuts') return IDES;
  return [];
}

/** A typing session is a code snippet or a command line; never averaged together. */
export type TypingFamily = 'code' | 'commands';

export function typingFamily(language: string): TypingFamily | null {
  if ((SNIPPET_LANGUAGES as readonly string[]).includes(language)) return 'code';
  if ((COMMAND_MODULES as readonly string[]).includes(language)) return 'commands';
  return null;
}

/** The filter with any inconsistent part reset (unknown scope, a source of another scope…). */
export function sanitizeStatsFilter(x: Partial<StatsFilter> | undefined): StatsFilter {
  const scope = STATS_SCOPES.includes(x?.scope as StatsScope) ? (x!.scope as StatsScope) : 'all';
  const source = x?.source && scopeSources(scope).includes(x.source) ? x.source : 'all';
  const period = STATS_PERIODS.includes(x?.period as StatsPeriod) ? (x!.period as StatsPeriod) : 'all';
  return { scope, source, period, exams: x?.exams === true, multi: x?.multi === true };
}

/** First local day of the period, or null for the whole history. */
export function periodStart(period: StatsPeriod, today: string): string | null {
  return period === 'all' ? null : addDays(today, -(Number(period) - 1));
}

/** Sessions matching the filter, in the same order. `today`: the local day the period ends on. */
export function filterSessions(sessions: readonly SessionResult[], filter: StatsFilter, today: string, offsetMinutes?: number): SessionResult[] {
  const from = periodStart(filter.period, today);
  return sessions.filter((s) => {
    if (!filter.exams && s.examId !== undefined) return false;
    if (!filter.multi && isMultiSession(s)) return false;
    if (from !== null) {
      const day = sessionDay(s, offsetMinutes);
      if (day === null || day < from || day > today) return false;
    }
    if (filter.scope === 'all') return true;
    if (filter.scope === 'shortcuts') return s.kind === 'shortcuts' && (filter.source === 'all' || s.ide === filter.source);
    return s.kind === 'typing' && typingFamily(s.language) === filter.scope && (filter.source === 'all' || s.language === filter.source);
  });
}

/** True when the session was played in an exam. */
export function isExamSession(s: SessionResult): boolean {
  return s.examId !== undefined;
}

/** True when the session was a LAN multiplayer race. */
export function isMultiSession(s: SessionResult): boolean {
  return s.kind === 'typing' && s.multi !== undefined;
}

/** History badge of a multiplayer run: "course multi, 2e sur 4". */
export function multiLabel(m: { rank: number | null; players: number }): string {
  if (m.rank === null) return `course multi, ${m.players} joueurs`;
  return `course multi, ${m.rank === 1 ? '1er' : `${m.rank}e`} sur ${m.players}`;
}

/** Typing results of one family only (code snippets or command lines). */
export function familyResults(results: readonly TypingSessionResult[], family: TypingFamily): TypingSessionResult[] {
  return results.filter((r) => typingFamily(r.language) === family);
}

/** A value at a moment, for the time charts. */
export interface TimedValue {
  /** Epoch milliseconds. */
  t: number;
  v: number;
  /** What the point is (snippet title, IDE…), shown in the tooltip. */
  label?: string;
}

/** One point per typing session: speed or accuracy (in %), oldest first; unreadable dates skipped. */
export function typingPoints(
  results: readonly TypingSessionResult[],
  metric: 'wpm' | 'accuracy',
  label: (r: TypingSessionResult) => string = () => '',
): TimedValue[] {
  return results
    .map((r) => ({ t: Date.parse(r.date), v: metric === 'wpm' ? r.wpm : r.accuracy * 100, label: label(r) }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
}

/** Average answer time (seconds, right answers only) of each shortcut session, oldest first. */
export function shortcutTimePoints(results: readonly ShortcutSessionResult[], label: (r: ShortcutSessionResult) => string = () => ''): TimedValue[] {
  return results
    .map((r) => ({ t: Date.parse(r.date), v: average(r.attempts.filter((a) => a.correct).map((a) => a.timeMs)) / 1000, label: label(r) }))
    .filter((p) => Number.isFinite(p.t) && p.v > 0)
    .sort((a, b) => a.t - b.t);
}

/** Moving average of the values of the points (same moments). */
export function movingAveragePoints(points: readonly TimedValue[], window: number): TimedValue[] {
  const avg = movingAverage(points.map((p) => p.v), window);
  return points.map((p, i) => ({ t: p.t, v: avg[i], label: p.label }));
}

// ----- mastery -----

export interface MasteryRow {
  category: string;
  total: number;
  /** Shortcuts already answered at least once (they have a Leitner box). */
  seen: number;
  /** Shortcuts in box 4 or 5. */
  mastered: number;
  /** From 0 (all unseen or in box 1) to 1 (all in box 5): average of (box - 1) / 4. */
  score: number;
}

/** Mastery of each category from the Leitner boxes, in the order of `categories`; empty ones skipped. */
export function masteryByCategory(
  shortcuts: readonly { id: string; category: string }[],
  srs: SrsState,
  categories: readonly string[],
): MasteryRow[] {
  return categories
    .map((category) => {
      const list = shortcuts.filter((s) => s.category === category);
      const boxes = list.map((s) => srs.cards[`shortcut:${s.id}`]?.box ?? 0);
      return {
        category,
        total: list.length,
        seen: boxes.filter((b) => b > 0).length,
        mastered: boxes.filter((b) => b >= 4).length,
        score: list.length ? boxes.reduce((sum, b) => sum + (b > 0 ? (b - 1) / 4 : 0), 0) / list.length : 0,
      };
    })
    .filter((r) => r.total > 0);
}
