// Catalogue of the race texts and of the quiz questions, read from data/ by the server (the
// files are not modified). For the races the server only keeps what it needs: id, family,
// language/module, tags, difficulty, length.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RaceFamily } from '../src/net/protocol.ts';
import type { RaceItem } from '../src/net/race-items.ts';
import type { QuizBank } from '../src/net/room.ts';
import type { QuizSourceQuestion } from '../src/engine/quiz.ts';

interface RawItem {
  id?: unknown;
  language?: unknown;
  tags?: unknown;
  difficulty?: unknown;
  code?: unknown;
}

function readFamily(dir: string, family: RaceFamily): RaceItem[] {
  const out: RaceItem[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const items = JSON.parse(readFileSync(join(dir, file), 'utf8')) as RawItem[];
    for (const i of items) {
      if (typeof i.id !== 'string' || typeof i.language !== 'string' || typeof i.code !== 'string' || !i.code) continue;
      out.push({
        id: i.id,
        family,
        source: i.language,
        tags: Array.isArray(i.tags) ? i.tags.filter((t): t is string => typeof t === 'string') : [],
        difficulty: typeof i.difficulty === 'number' ? i.difficulty : 1,
        length: i.code.length,
      });
    }
  }
  return out;
}

/** Snippets and command lines (shortcuts are not raced). */
export function loadRaceItems(dataDir: string): RaceItem[] {
  return [...readFamily(join(dataDir, 'snippets'), 'code'), ...readFamily(join(dataDir, 'commands'), 'commands')];
}

function strings(x: unknown): string[] | undefined {
  return Array.isArray(x) && x.every((v) => typeof v === 'string') ? (x as string[]) : undefined;
}

/**
 * Quiz categories (data/quiz/*.json, checked by `npm run validate-data`). A question without a
 * multiple choice or a typed answer is skipped.
 */
export function loadQuizCategories(dataDir: string): QuizBank[] {
  const dir = join(dataDir, 'quiz');
  const out: QuizBank[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { id?: unknown; group?: unknown; questions?: unknown };
    if (typeof raw.id !== 'string' || typeof raw.group !== 'string' || !Array.isArray(raw.questions)) continue;
    const questions: QuizSourceQuestion[] = [];
    for (const q of raw.questions as Record<string, unknown>[]) {
      if (typeof q.id !== 'string' || typeof q.question !== 'string') continue;
      const answers = strings(q.answers);
      const typed = strings(q.typed);
      if (!(answers && answers.length >= 2) && !(typed && typed.length >= 1)) continue;
      questions.push({
        id: q.id,
        question: q.question,
        ...(typeof q.code === 'string' ? { code: q.code } : {}),
        ...(answers ? { answers } : {}),
        ...(typed ? { typed } : {}),
      });
    }
    out.push({ id: raw.id, group: raw.group, questions });
  }
  return out;
}
