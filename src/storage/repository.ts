// The ONLY data access layer: training content and saved sessions both go through
// `Repository`. Today: JSON bundled by Vite + the browser's localStorage. A future
// backend only has to provide another implementation; the screens do not change.
import { bundledShortcuts, bundledTutorials, bundledTypingItems } from '../data/catalog.ts';
import { IDES } from '../data/schema.ts';
import type { CommandModule, Ide, Shortcut, SnippetLanguage, Tutorial, TypingItem } from '../data/schema.ts';
import type { ShortcutAttempt, ShortcutMode } from '../engine/session.ts';
import { buildBackup, mergeSessions } from './backup.ts';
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
}

export type SessionResult = TypingSessionResult | ShortcutSessionResult;

export type Theme = 'dark' | 'light';

export type ImportResult =
  | { ok: true; added: number; duplicates: number; total: number }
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
   * replaces the history with them ("replace"). Never rejects; on failure the history is unchanged.
   */
  importSessions(backup: SessionBackup, mode: ImportMode): Promise<ImportResult>;
  /** Display theme, dark by default. Synchronous: needed before the first paint. */
  getTheme(): Theme;
  setTheme(theme: Theme): void;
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

/**
 * True when `x` has every field the statistics read, with the right type. The language is
 * only required to be a string (a removed language must not erase its history); the IDE
 * must be known because the screens look up its label.
 */
export function isSessionResult(x: unknown): x is SessionResult {
  if (!isObject(x) || !isString(x.id) || !isString(x.date)) return false;
  if (x.kind === 'typing') {
    return (
      isString(x.itemId) &&
      isString(x.language) &&
      [x.chars, x.durationMs, x.wpm, x.accuracy, x.totalKeystrokes, x.correctKeystrokes].every(isNumber) &&
      isObject(x.errorsByChar) &&
      Object.values(x.errorsByChar).every(isNumber)
    );
  }
  if (x.kind === 'shortcuts') {
    return (
      (IDES as readonly unknown[]).includes(x.ide) &&
      (x.mode === 'real' || x.mode === 'recognition' || x.mode === 'mixed') &&
      Array.isArray(x.attempts) &&
      x.attempts.every(isAttempt) &&
      (x.tutorialId === undefined || isString(x.tutorialId))
    );
  }
  return false;
}

const STORAGE_KEY = 'vstr:sessions:v1';
const THEME_KEY = 'vstr:theme:v1';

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
      if (write(sessions)) return true;
      // Full storage (QuotaExceededError): drop the oldest half of the history, retry once.
      const kept = sessions.slice(Math.floor((sessions.length - 1) / 2));
      return kept.length < sessions.length && write(kept);
    },
    async listSessions() {
      return read();
    },
    async clearSessions() {
      storage.removeItem(STORAGE_KEY);
    },
    async exportSessions() {
      return buildBackup(read(), new Date(), readTheme());
    },
    async importSessions(backup, mode) {
      if (!backup.sessions.every(isSessionResult)) {
        return { ok: false, error: 'Fichier invalide : des sessions sont mal formées. L\'historique n\'a pas été modifié.' };
      }
      const merged = mergeSessions(read(), backup.sessions, mode);
      // setItem either stores everything or throws and leaves the old value: no partial import.
      if (!write(merged.sessions)) {
        return { ok: false, error: 'Import impossible : stockage plein ou bloqué. L\'historique n\'a pas été modifié.' };
      }
      return { ok: true, added: merged.added, duplicates: merged.duplicates, total: merged.sessions.length };
    },
    getTheme: readTheme,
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
