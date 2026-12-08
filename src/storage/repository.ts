// The ONLY data access layer: training content and saved sessions both go through
// `Repository`. Today: JSON bundled by Vite + the browser's localStorage. A future
// backend only has to provide another implementation; the screens do not change.
import { bundledQuizCategories, bundledShortcuts, bundledTutorials, bundledTypingItems } from '../data/catalog.ts';
import { IDES } from '../data/schema.ts';
import type { CommandModule, Ide, QuizCategory, Shortcut, SnippetLanguage, Tutorial, TypingItem } from '../data/schema.ts';
import { isDayKey } from '../engine/day.ts';
import { boundedGoalValue } from '../engine/daily.ts';
import type { DifficultyFilter } from '../engine/filters.ts';
import type { ShortcutAttempt, ShortcutMode } from '../engine/session.ts';
import { EXAM_MINUTES } from '../engine/exam.ts';
import type { ExamKind, ExamMinutes } from '../engine/exam.ts';
import { QUIZ_COUNTS, isQuizModeId, quizRecords } from '../engine/quiz.ts';
import type { QuizModeId, QuizRecord } from '../engine/quiz.ts';
import { MAX_STORED_BIGRAMS, PACE_CHECKPOINTS } from '../engine/typing.ts';
import type { BigramLog } from '../engine/typing.ts';
import type { StatsFilter } from '../stats/aggregate.ts';
import { applyAnswers, parseSrs, sessionAnswers, srsFromHistory } from '../engine/srs.ts';
import type { SrsState } from '../engine/srs.ts';
import { NAME_MAX_LENGTH, isRaceConfig, sanitizeName } from '../net/protocol.ts';
import type { RaceConfig } from '../net/protocol.ts';
import { buildBackup, mergeById, mergeSessions } from './backup.ts';
import type { ImportMode, SessionBackup } from './backup.ts';

export type TypingSource = SnippetLanguage | CommandModule;

export interface TypingSessionResult {
  kind: 'typing';
  id: string;
  /** ISO date of the end of the session. */
  date: string;
  itemId: string;
  language: TypingSource;
  chars: number;
  durationMs: number;
  wpm: number;
  accuracy: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  errorsByChar: Record<string, number>;
  /** Local day ('YYYY-MM-DD') when the item was played as the challenge of that day. */
  dailyKey?: string;
  /**
   * Transitions between two characters ('->', ' {'…): total time and count, the slowest
   * MAX_STORED_BIGRAMS only. Absent from sessions saved before the typing log existed.
   */
  slowBigrams?: BigramLog;
  /** Elapsed time at 10 %, 20 %… 100 % of the text (ghost at the real pace). Absent from older sessions. */
  paceCheckpointsMs?: number[];
  /** Set when the run was part of an exam (same id for every run of that exam). */
  examId?: string;
  /** Set when the run was a LAN multiplayer race. */
  multi?: MultiRaceInfo;
}

/** A run played in a multiplayer race: its rank (null when the server did not confirm it) among `players`. */
export interface MultiRaceInfo {
  raceId: string;
  rank: number | null;
  players: number;
}

export interface ShortcutSessionResult {
  kind: 'shortcuts';
  id: string;
  date: string;
  ide: Ide;
  /** "mixed": a tutorial drill, each attempt carries its own mode. */
  mode: ShortcutMode | 'mixed';
  attempts: ShortcutAttempt[];
  /** Set when the session was a tutorial lesson drill. */
  tutorialId?: string;
  /** Set when the session was the daily spaced-repetition review ("Révision du jour"). */
  review?: 'srs';
  /** Local day ('YYYY-MM-DD') when the session was the challenge of that day. */
  dailyKey?: string;
  /** Set when the session was a shortcut exam. */
  examId?: string;
}

export type SessionResult = TypingSessionResult | ShortcutSessionResult;

/** A finished quiz game (kept apart from the typing sessions: not in the speed statistics). */
export interface QuizResult {
  id: string;
  /** ISO date of the end of the game. */
  date: string;
  /** A category id, or QUIZ_MIX_ALL / QUIZ_MIX_CFPT. */
  category: string;
  mode: QuizModeId;
  questions: number;
  correct: number;
  score: number;
  /** Longest run of right answers. */
  bestStreak: number;
  /** Day key (YYYY-MM-DD) when the game was the challenge of the day. */
  daily?: string;
  /** Multiplayer game: final rank among the players. */
  multi?: { rank: number; players: number };
}

/** Oldest results are dropped above this. */
export const MAX_QUIZ_RESULTS = 1000;

export type Theme = 'dark' | 'light';

/** Last filters of the Code and Commandes screens. Every field is optional. */
export interface TypingPreferences {
  source?: string;
  difficulty?: DifficultyFilter;
  schoolOnly?: boolean;
  tag?: string;
  query?: string;
  /** Favour snippets rich in the characters the user misses. */
  weakFocus?: boolean;
}

/** Last settings of the Raccourcis screen. */
export interface ShortcutPreferences {
  ide?: Ide;
  mode?: ShortcutMode;
  category?: string;
  difficulty?: DifficultyFilter;
  length?: number;
  recognitionAll?: boolean;
  /** "Mes points faibles" mode. */
  weakOnly?: boolean;
}

/** Last settings of the Examen screen. */
export interface ExamPreferences {
  kind?: ExamKind;
  minutes?: ExamMinutes;
  /** Language (code exam) or module (commands exam). */
  source?: string;
  schoolOnly?: boolean;
  ide?: Ide;
}

/** Goal of the day ("Aujourd'hui" card): snippets OR shortcut answers. */
export interface DailyPreferences {
  snippets?: number;
  shortcuts?: number;
}

/** Last settings of the Quiz screen. */
export interface QuizPreferences {
  category?: string;
  mode?: QuizModeId;
  count?: number;
}

/** Multiplayer page: the name and the last room settings. */
export interface MultiPreferences {
  name?: string;
  config?: RaceConfig;
}

export interface Preferences {
  code?: TypingPreferences;
  commands?: TypingPreferences;
  shortcuts?: ShortcutPreferences;
  daily?: DailyPreferences;
  exam?: ExamPreferences;
  multi?: MultiPreferences;
  quiz?: QuizPreferences;
  /** Filters of the Statistiques page. */
  stats?: Partial<StatsFilter>;
  /** First-visit banner: closed for good once `dismissed` is true. */
  onboarding?: { dismissed?: boolean };
}

export type ImportResult =
  | { ok: true; added: number; duplicates: number; total: number; quizAdded: number }
  | { ok: false; error: string };

export interface Repository {
  listTypingItems(source: TypingSource): Promise<TypingItem[]>;
  listShortcuts(ide: Ide): Promise<Shortcut[]>;
  /** Lessons of an IDE, in learning order. */
  listTutorials(ide: Ide): Promise<Tutorial[]>;
  /**
   * Saves a finished session. Never rejects: resolves to false when the storage is full or
   * blocked, so the screen can say the result was not kept.
   */
  saveSession(result: SessionResult): Promise<boolean>;
  /** Oldest first. */
  listSessions(): Promise<SessionResult[]>;
  clearSessions(): Promise<void>;
  /** The whole history in the versioned export format (see backup.ts). */
  exportSessions(): Promise<SessionBackup>;
  /**
   * Adds the sessions of an already validated backup ("merge", duplicates by id skipped) or
   * replaces the history with them ("replace"). The quiz results of the file are handled the
   * same way; a file without quiz results leaves them as they are. Never rejects; on failure
   * the history is unchanged.
   */
  importSessions(backup: SessionBackup, mode: ImportMode): Promise<ImportResult>;
  /** Display theme, dark by default. Synchronous: needed before the first paint. */
  getTheme(): Theme;
  setTheme(theme: Theme): void;
  /** Last filters of each screen (empty object when nothing is saved). Synchronous, like the theme. */
  getPreferences(): Preferences;
  /** Replaces the given sections (`code`, `commands`, `shortcuts`, `daily`, `exam`, `multi`, `stats`, `onboarding`), keeps the others. */
  setPreferences(patch: Preferences): void;
  /**
   * Leitner boxes of the shortcuts and commands. Built from the history the first time (so
   * nothing already practised is lost), then kept up to date by `saveSession`.
   */
  getSrs(): Promise<SrsState>;
  /** Stores the boxes (after each answer of a review). False when the storage is full or blocked. */
  saveSrs(state: SrsState): Promise<boolean>;
  /** Quiz categories: languages first, then CFPT modules. */
  listQuizCategories(): Promise<QuizCategory[]>;
  /** Saves a finished quiz game. Never rejects: false when the storage is full or blocked. */
  saveQuizResult(result: QuizResult): Promise<boolean>;
  /** Oldest first. */
  listQuizResults(): Promise<QuizResult[]>;
  /** Forgets the quiz results only (the typing history is kept). */
  clearQuizResults(): Promise<void>;
  /** Best solo score per category and mode, highest first. */
  getQuizRecords(): Promise<QuizRecord[]>;
}

// ----- validation of what localStorage gives back (edited by hand, older app, other tab…) -----

type Obj = Record<string, unknown>;

function isObject(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isString(x: unknown): x is string {
  return typeof x === 'string' && x !== '';
}

function isNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

function isAttempt(x: unknown): x is ShortcutAttempt {
  return (
    isObject(x) &&
    isString(x.shortcutId) &&
    (x.mode === 'real' || x.mode === 'recognition') &&
    typeof x.correct === 'boolean' &&
    isNumber(x.timeMs) &&
    typeof x.answer === 'string'
  );
}

function isBigramLog(x: unknown): x is BigramLog {
  if (!isObject(x)) return false;
  const rows = Object.entries(x);
  return (
    rows.length <= MAX_STORED_BIGRAMS &&
    rows.every(([k, r]) => k.length === 2 && isObject(r) && isNumber(r.totalMs) && r.totalMs >= 0 && isNumber(r.count) && Number.isInteger(r.count) && r.count > 0)
  );
}

function isMultiRaceInfo(x: unknown): x is MultiRaceInfo {
  return (
    isObject(x) &&
    isString(x.raceId) && x.raceId.length <= 64 &&
    (x.rank === null || (Number.isInteger(x.rank) && (x.rank as number) >= 1 && (x.rank as number) <= 100)) &&
    Number.isInteger(x.players) && (x.players as number) >= 1 && (x.players as number) <= 100 &&
    (x.rank === null || (x.rank as number) <= (x.players as number))
  );
}

function isPaceCheckpoints(x: unknown): x is number[] {
  return (
    Array.isArray(x) &&
    x.length === PACE_CHECKPOINTS &&
    x.every((v, i) => isNumber(v) && v >= 0 && (i === 0 || v >= (x[i - 1] as number)))
  );
}

/**
 * True when `x` has every field the statistics read, with the right type. The language is
 * only required to be a string (a removed language must not erase its history); the IDE
 * must be known because the screens look up its label.
 */
export function isSessionResult(x: unknown): x is SessionResult {
  if (!isObject(x) || !isString(x.id) || !isString(x.date)) return false;
  if (x.dailyKey !== undefined && !isDayKey(x.dailyKey)) return false;
  if (x.examId !== undefined && !isString(x.examId)) return false;
  if (x.kind === 'typing') {
    return (
      isString(x.itemId) &&
      isString(x.language) &&
      [x.chars, x.durationMs, x.wpm, x.accuracy, x.totalKeystrokes, x.correctKeystrokes].every(isNumber) &&
      isObject(x.errorsByChar) &&
      Object.values(x.errorsByChar).every(isNumber) &&
      (x.slowBigrams === undefined || isBigramLog(x.slowBigrams)) &&
      (x.paceCheckpointsMs === undefined || isPaceCheckpoints(x.paceCheckpointsMs)) &&
      (x.multi === undefined || isMultiRaceInfo(x.multi))
    );
  }
  if (x.kind === 'shortcuts') {
    return (
      (IDES as readonly unknown[]).includes(x.ide) &&
      (x.mode === 'real' || x.mode === 'recognition' || x.mode === 'mixed') &&
      Array.isArray(x.attempts) &&
      x.attempts.every(isAttempt) &&
      (x.tutorialId === undefined || isString(x.tutorialId)) &&
      (x.review === undefined || x.review === 'srs')
    );
  }
  return false;
}

const DIFFICULTY_FILTERS: readonly unknown[] = ['all', '1', '2', '3'];

function pick<T>(x: Obj, key: string, ok: (v: unknown) => boolean): Partial<Record<string, T>> {
  return ok(x[key]) ? { [key]: x[key] as T } : {};
}

function typingPreferences(x: unknown): TypingPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'source', isString),
    ...pick(x, 'difficulty', (v) => DIFFICULTY_FILTERS.includes(v)),
    ...pick(x, 'schoolOnly', (v) => typeof v === 'boolean'),
    ...pick(x, 'tag', isString),
    ...pick(x, 'query', (v) => typeof v === 'string' && v.length <= 100),
    ...pick(x, 'weakFocus', (v) => typeof v === 'boolean'),
  };
}

function shortcutPreferences(x: unknown): ShortcutPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'ide', (v) => (IDES as readonly unknown[]).includes(v)),
    ...pick(x, 'mode', (v) => v === 'real' || v === 'recognition'),
    ...pick(x, 'category', isString),
    ...pick(x, 'difficulty', (v) => DIFFICULTY_FILTERS.includes(v)),
    ...pick(x, 'length', (v) => isNumber(v) && Number.isInteger(v) && v > 0 && v <= 100),
    ...pick(x, 'recognitionAll', (v) => typeof v === 'boolean'),
    ...pick(x, 'weakOnly', (v) => typeof v === 'boolean'),
  };
}

function dailyPreferences(x: unknown): DailyPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'snippets', (v) => boundedGoalValue('snippets', v) !== undefined),
    ...pick(x, 'shortcuts', (v) => boundedGoalValue('shortcuts', v) !== undefined),
  };
}

const EXAM_KINDS: readonly unknown[] = ['code', 'commands', 'shortcuts'];

function examPreferences(x: unknown): ExamPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'kind', (v) => EXAM_KINDS.includes(v)),
    ...pick(x, 'minutes', (v) => (EXAM_MINUTES as readonly unknown[]).includes(v)),
    ...pick(x, 'source', isString),
    ...pick(x, 'schoolOnly', (v) => typeof v === 'boolean'),
    ...pick(x, 'ide', (v) => (IDES as readonly unknown[]).includes(v)),
  };
}

function multiPreferences(x: unknown): MultiPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'name', (v) => typeof v === 'string' && sanitizeName(v) === v && [...v].length <= NAME_MAX_LENGTH),
    ...pick(x, 'config', isRaceConfig),
  };
}

const STATS_SCOPES: readonly unknown[] = ['all', 'code', 'commands', 'shortcuts'];
const STATS_PERIODS: readonly unknown[] = ['7', '30', 'all'];

function statsPreferences(x: unknown): Partial<StatsFilter> | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'scope', (v) => STATS_SCOPES.includes(v)),
    ...pick(x, 'source', isString),
    ...pick(x, 'period', (v) => STATS_PERIODS.includes(v)),
    ...pick(x, 'exams', (v) => typeof v === 'boolean'),
    ...pick(x, 'multi', (v) => typeof v === 'boolean'),
  };
}

function isCount(x: unknown, max: number): x is number {
  return Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max;
}

/** True when `x` has every field the Quiz screen reads, with the right type and bounds. */
export function isQuizResult(x: unknown): x is QuizResult {
  if (!isObject(x)) return false;
  const multi = x.multi;
  return (
    isString(x.id) && x.id.length <= 64 &&
    isString(x.date) && !Number.isNaN(Date.parse(x.date)) &&
    isString(x.category) && x.category.length <= 64 &&
    isQuizModeId(x.mode) &&
    isCount(x.questions, 1000) && x.questions >= 1 &&
    isCount(x.correct, x.questions) &&
    isCount(x.score, 10_000_000) &&
    isCount(x.bestStreak, x.questions) &&
    (x.daily === undefined || isDayKey(x.daily)) &&
    (multi === undefined ||
      (isObject(multi) && isCount(multi.players, 100) && multi.players >= 1 && isCount(multi.rank, multi.players) && multi.rank >= 1))
  );
}

function quizPreferences(x: unknown): QuizPreferences | undefined {
  if (!isObject(x)) return undefined;
  return {
    ...pick(x, 'category', (v) => isString(v) && v.length <= 64),
    ...pick(x, 'mode', isQuizModeId),
    ...pick(x, 'count', (v) => (QUIZ_COUNTS as readonly unknown[]).includes(v)),
  };
}

/** Keeps only the known fields with the right type (the stored value may be edited, or older). */
export function sanitizePreferences(x: unknown): Preferences {
  if (!isObject(x)) return {};
  const out: Preferences = {};
  const code = typingPreferences(x.code);
  const commands = typingPreferences(x.commands);
  const shortcuts = shortcutPreferences(x.shortcuts);
  if (code) out.code = code;
  if (commands) out.commands = commands;
  if (shortcuts) out.shortcuts = shortcuts;
  const daily = dailyPreferences(x.daily);
  if (daily) out.daily = daily;
  const exam = examPreferences(x.exam);
  if (exam) out.exam = exam;
  const multi = multiPreferences(x.multi);
  if (multi) out.multi = multi;
  const quiz = quizPreferences(x.quiz);
  if (quiz) out.quiz = quiz;
  const stats = statsPreferences(x.stats);
  if (stats) out.stats = stats;
  if (isObject(x.onboarding)) out.onboarding = pick(x.onboarding, 'dismissed', (v) => typeof v === 'boolean');
  return out;
}

const STORAGE_KEY = 'vstr:sessions:v1';
const THEME_KEY = 'vstr:theme:v1';
const PREFS_KEY = 'vstr:prefs:v1';
const SRS_KEY = 'vstr:srs:v1';
const QUIZ_KEY = 'vstr:quiz:v1';

/** Bundled content + localStorage. `storage` is injectable for tests. */
export function createLocalRepository(storage: Storage = window.localStorage): Repository {
  /** Saved sessions; malformed entries are skipped (and dropped at the next save). */
  function read(): SessionResult[] {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isSessionResult) : [];
    } catch {
      return [];
    }
  }

  function write(sessions: SessionResult[]): boolean {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(sessions));
      return true;
    } catch {
      return false;
    }
  }

  function readPreferences(): Preferences {
    try {
      const raw = storage.getItem(PREFS_KEY);
      return raw ? sanitizePreferences(JSON.parse(raw)) : {};
    } catch {
      return {};
    }
  }

  /** Stored boxes, or null when absent or unreadable (then rebuilt from the history). */
  function readSrs(): SrsState | null {
    try {
      const raw = storage.getItem(SRS_KEY);
      return raw ? parseSrs(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  function writeSrs(state: SrsState): boolean {
    try {
      storage.setItem(SRS_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  /** The boxes are derived from the history: dropped when it is replaced, rebuilt on next read. */
  function forgetSrs(): void {
    try {
      storage.removeItem(SRS_KEY);
    } catch {
      // Blocked storage: nothing was stored either.
    }
  }

  /** Saved quiz results; malformed entries are skipped. */
  function readQuiz(): QuizResult[] {
    try {
      const raw = storage.getItem(QUIZ_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isQuizResult) : [];
    } catch {
      return [];
    }
  }

  function writeQuiz(results: QuizResult[]): boolean {
    try {
      storage.setItem(QUIZ_KEY, JSON.stringify(results.slice(-MAX_QUIZ_RESULTS)));
      return true;
    } catch {
      return false;
    }
  }

  function readTheme(): Theme {
    try {
      return storage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }

  return {
    async listTypingItems(source) {
      return bundledTypingItems(source);
    },
    async listShortcuts(ide) {
      return bundledShortcuts(ide);
    },
    async listTutorials(ide) {
      return bundledTutorials(ide);
    },
    async saveSession(result) {
      const sessions = [...read(), result];
      let ok = write(sessions);
      if (!ok) {
        // Full storage (QuotaExceededError): drop the oldest half of the history, retry once.
        const kept = sessions.slice(Math.floor((sessions.length - 1) / 2));
        ok = kept.length < sessions.length && write(kept);
      }
      // Boxes already built: apply this session (re-applying a review answer changes nothing).
      // Not built yet: the next getSrs() replays the history, this session included.
      const srs = readSrs();
      if (srs) writeSrs(applyAnswers(srs, sessionAnswers(result)));
      return ok;
    },
    async listSessions() {
      return read();
    },
    async clearSessions() {
      storage.removeItem(STORAGE_KEY);
      forgetSrs();
    },
    async exportSessions() {
      return buildBackup(read(), new Date(), readTheme(), readQuiz());
    },
    async importSessions(backup, mode) {
      if (!backup.sessions.every(isSessionResult)) {
        return { ok: false, error: 'Fichier invalide : des sessions sont mal formées. L\'historique n\'a pas été modifié.' };
      }
      if (backup.quiz && !backup.quiz.every(isQuizResult)) {
        return { ok: false, error: 'Fichier invalide : des résultats de quiz sont mal formés. L\'historique n\'a pas été modifié.' };
      }
      const failed = { ok: false as const, error: 'Import impossible : stockage plein ou bloqué. L\'historique n\'a pas été modifié.' };
      const before = read();
      const merged = mergeSessions(before, backup.sessions, mode);
      // setItem either stores everything or throws and leaves the old value: no partial import.
      if (!write(merged.sessions)) return failed;
      let quizAdded = 0;
      if (backup.quiz) {
        const quiz = mergeById(readQuiz(), backup.quiz, mode);
        if (!writeQuiz(quiz.sessions)) {
          write(before);
          return failed;
        }
        quizAdded = quiz.added;
      }
      forgetSrs();
      return { ok: true, added: merged.added, duplicates: merged.duplicates, total: merged.sessions.length, quizAdded };
    },
    async getSrs() {
      const stored = readSrs();
      if (stored) return stored;
      const built = srsFromHistory(read());
      writeSrs(built);
      return built;
    },
    async saveSrs(state) {
      return writeSrs(state);
    },
    async listQuizCategories() {
      return bundledQuizCategories();
    },
    async saveQuizResult(result) {
      return writeQuiz([...readQuiz(), result]);
    },
    async listQuizResults() {
      return readQuiz();
    },
    async clearQuizResults() {
      try {
        storage.removeItem(QUIZ_KEY);
      } catch {
        // Blocked storage: nothing was stored either.
      }
    },
    async getQuizRecords() {
      return quizRecords(readQuiz());
    },
    getTheme: readTheme,
    getPreferences: readPreferences,
    setPreferences(patch) {
      try {
        storage.setItem(PREFS_KEY, JSON.stringify(sanitizePreferences({ ...readPreferences(), ...patch })));
      } catch {
        // Storage blocked or full: the filters are simply not remembered.
      }
    },
    setTheme(theme) {
      try {
        storage.setItem(THEME_KEY, theme);
      } catch {
        // Storage blocked (private mode…): the choice simply lasts for this page.
      }
    },
  };
}

export function newSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

let current: Repository | null = null;

/** The repository used by the app, created on first use. */
export function repository(): Repository {
  current ??= createLocalRepository();
  return current;
}
