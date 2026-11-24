// The ONLY data access layer: training content and saved sessions both go through
// `Repository`. Today: JSON bundled by Vite + the browser's localStorage. A future
// backend only has to provide another implementation; the screens do not change.
import { bundledShortcuts, bundledTutorials, bundledTypingItems } from '../data/catalog.ts';
import type { CommandModule, Ide, Shortcut, SnippetLanguage, Tutorial, TypingItem } from '../data/schema.ts';
import type { ShortcutAttempt, ShortcutMode } from '../engine/session.ts';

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
  /** Display theme, dark by default. Synchronous: needed before the first paint. */
  getTheme(): Theme;
  setTheme(theme: Theme): void;
}

const STORAGE_KEY = 'vstr:sessions:v1';
const THEME_KEY = 'vstr:theme:v1';

/** Bundled content + localStorage. `storage` is injectable for tests. */
export function createLocalRepository(storage: Storage = window.localStorage): Repository {
  function read(): SessionResult[] {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as SessionResult[]) : [];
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
    getTheme() {
      try {
        return storage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
      } catch {
        return 'dark';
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
