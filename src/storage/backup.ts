// Export / import of the training history as a JSON file. Pure: no DOM, no storage, so the
// validation and the merge can be unit-tested. The repository does the reading and writing.
import { isQuizResult, isSessionResult } from './repository.ts';
import type { QuizResult, SessionResult, Theme } from './repository.ts';

export const BACKUP_VERSION = 1;

/** The exported file. `theme` is informative: an import never changes the display theme. */
export interface SessionBackup {
  version: typeof BACKUP_VERSION;
  /** ISO date of the export. */
  exportedAt: string;
  /** Oldest first. */
  sessions: SessionResult[];
  theme?: Theme;
  /** Quiz results (optional: files exported before the quiz have none). */
  quiz?: QuizResult[];
}

export type ImportMode = 'merge' | 'replace';

export type ParseResult = { ok: true; backup: SessionBackup } | { ok: false; error: string };

export function buildBackup(sessions: readonly SessionResult[], now: Date, theme?: Theme, quiz: readonly QuizResult[] = []): SessionBackup {
  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    sessions: [...sessions],
    ...(theme ? { theme } : {}),
    ...(quiz.length ? { quiz: [...quiz] } : {}),
  };
}

/** File name proposed for the download, e.g. vstr-historique-2026-11-24.json. */
export function backupFileName(now: Date): string {
  return `vstr-historique-${now.toISOString().slice(0, 10)}.json`;
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const NOT_A_BACKUP = 'Fichier invalide : ce n\'est pas une sauvegarde de VsStudioTypeRace.';

function checkSessions(list: unknown[]): ParseResult | SessionResult[] {
  const bad = list.filter((s) => !isSessionResult(s)).length;
  if (bad > 0) {
    return {
      ok: false,
      error: `Fichier invalide : ${bad} session${bad > 1 ? 's' : ''} sur ${list.length} ${bad > 1 ? 'sont incomplètes ou mal formées' : 'est incomplète ou mal formée'}. Rien n'a été importé.`,
    };
  }
  return list as SessionResult[];
}

/**
 * Reads an exported file. Strict: one malformed session rejects the whole file, so an import
 * never half-succeeds. Also accepts a bare array of sessions (the raw content of the
 * localStorage key `vstr:sessions:v1`, the format before the versioned envelope).
 */
export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Fichier invalide : ce n\'est pas du JSON lisible.' };
  }
  if (Array.isArray(data)) {
    const sessions = checkSessions(data);
    if (!Array.isArray(sessions)) return sessions;
    return { ok: true, backup: { version: BACKUP_VERSION, exportedAt: '', sessions } };
  }
  if (!isObject(data) || !('version' in data)) return { ok: false, error: NOT_A_BACKUP };
  if (data.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: `Version de sauvegarde inconnue (${JSON.stringify(data.version)}) : cette application lit la version ${BACKUP_VERSION}. Rien n'a été importé.`,
    };
  }
  if (!Array.isArray(data.sessions)) return { ok: false, error: NOT_A_BACKUP };
  const sessions = checkSessions(data.sessions);
  if (!Array.isArray(sessions)) return sessions;
  if ('quiz' in data && (!Array.isArray(data.quiz) || !data.quiz.every(isQuizResult))) {
    return { ok: false, error: 'Fichier invalide : des résultats de quiz sont incomplets ou mal formés. Rien n\'a été importé.' };
  }
  return {
    ok: true,
    backup: {
      version: BACKUP_VERSION,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
      sessions,
      ...(data.theme === 'dark' || data.theme === 'light' ? { theme: data.theme } : {}),
      ...(Array.isArray(data.quiz) ? { quiz: data.quiz as QuizResult[] } : {}),
    },
  };
}

export interface MergeResult<T = SessionResult> {
  sessions: T[];
  /** Sessions of the file that were added. */
  added: number;
  /** Sessions of the file skipped because their id was already there. */
  duplicates: number;
}

/**
 * "merge": the history plus the sessions of the file whose id is new (the existing copy wins);
 * "replace": the sessions of the file only (duplicated ids inside the file kept once).
 * The result is sorted oldest first, like the history. Also used for the quiz results.
 */
export function mergeSessions(existing: readonly SessionResult[], incoming: readonly SessionResult[], mode: ImportMode): MergeResult {
  return mergeById(existing, incoming, mode);
}

/** mergeSessions for any list of dated items with an id (quiz results). */
export function mergeById<T extends { id: string; date: string }>(existing: readonly T[], incoming: readonly T[], mode: ImportMode): MergeResult<T> {
  const base = mode === 'merge' ? existing : [];
  const seen = new Set(base.map((s) => s.id));
  const out = [...base];
  let duplicates = 0;
  for (const s of incoming) {
    if (seen.has(s.id)) {
      duplicates++;
      continue;
    }
    seen.add(s.id);
    out.push(s);
  }
  // Stable sort: sessions with the same date keep their order; an unreadable date goes last.
  const sorted = out
    .map((s, i) => {
      const t = Date.parse(s.date);
      return { s, i, t: Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t };
    })
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.s);
  return { sessions: sorted, added: out.length - base.length, duplicates };
}
