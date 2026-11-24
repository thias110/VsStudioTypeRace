// Catalogue of the race texts, read from data/ by the server (the files are not modified).
// The server only keeps what it needs: id, family, language/module, tags, difficulty, length.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RaceFamily } from '../src/net/protocol.ts';
import type { RaceItem } from '../src/net/race-items.ts';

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
