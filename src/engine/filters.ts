// Filters of the Code / Commandes and Raccourcis screens. Pure: unit-tested, and the
// screens only wire them to their controls.
import type { Difficulty, Shortcut, TypingItem } from '../data/schema.ts';

export type DifficultyFilter = 'all' | '1' | '2' | '3';

export const SCHOOL_TAG = 'ecole';

export function isSchoolStyle(item: TypingItem): boolean {
  return item.tags.includes(SCHOOL_TAG);
}

/** Lower case without accents, so "creer" finds "Créer". */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function matchesDifficulty(difficulty: Difficulty, filter: DifficultyFilter): boolean {
  return filter === 'all' || String(difficulty) === filter;
}

export interface TypingFilter {
  difficulty: DifficultyFilter;
  /** Only applied when the list has school-style items. */
  schoolOnly: boolean;
  /** A tag, or 'all'. */
  tag: string;
  /** Searched in the title (case and accents ignored). */
  query: string;
}

export const DEFAULT_TYPING_FILTER: TypingFilter = { difficulty: 'all', schoolOnly: true, tag: 'all', query: '' };

export function filterTypingItems(items: readonly TypingItem[], f: TypingFilter): TypingItem[] {
  const school = f.schoolOnly && items.some(isSchoolStyle);
  const words = normalizeSearch(f.query).split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (!matchesDifficulty(i.difficulty, f.difficulty)) return false;
    if (school && !isSchoolStyle(i)) return false;
    if (f.tag !== 'all' && !i.tags.includes(f.tag)) return false;
    const title = normalizeSearch(i.title);
    return words.every((w) => title.includes(w));
  });
}

export interface TagCount {
  tag: string;
  count: number;
}

/** Tags of a list, most used first (the school tag has its own checkbox). */
export function tagCounts(items: readonly TypingItem[]): TagCount[] {
  const counts = new Map<string, number>();
  for (const i of items) for (const t of i.tags) if (t !== SCHOOL_TAG) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterShortcutsByDifficulty(shortcuts: readonly Shortcut[], filter: DifficultyFilter): Shortcut[] {
  return shortcuts.filter((s) => matchesDifficulty(s.difficulty, filter));
}
