// Which texts a race can use. Pure. The server only needs the id, the length and the
// filtering fields of each item; the clients have the same catalogue and look the text up by id.
import type { RaceConfig, RaceFamily } from './protocol.ts';

export const SCHOOL_TAG = 'ecole';

export interface RaceItem {
  id: string;
  family: RaceFamily;
  /** Snippet language or command module. */
  source: string;
  tags: readonly string[];
  difficulty: number;
  /** Characters to type. */
  length: number;
}

/** Items matching the room settings. The school style only applies when the selection has some. */
export function raceCandidates(items: readonly RaceItem[], config: RaceConfig): RaceItem[] {
  const base = items.filter(
    (i) => i.family === config.family && (config.source === 'all' || i.source === config.source) && (config.difficulty === 'all' || String(i.difficulty) === config.difficulty),
  );
  const school = config.schoolOnly && base.some((i) => i.tags.includes(SCHOOL_TAG));
  return school ? base.filter((i) => i.tags.includes(SCHOOL_TAG)) : base;
}

/** A random item for the race, avoiding the previous one when there is a choice. */
export function pickRaceItem(items: readonly RaceItem[], config: RaceConfig, random: () => number, previousId: string | null = null): RaceItem | null {
  const pool = raceCandidates(items, config);
  if (pool.length === 0) return null;
  const others = pool.length > 1 ? pool.filter((i) => i.id !== previousId) : pool;
  return others[Math.min(others.length - 1, Math.floor(random() * others.length))];
}
