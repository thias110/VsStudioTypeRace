// Loads the JSON files of data/ at build time (Vite bundles them).
// Internal detail of src/storage/repository.ts: screens never import this file.
import type { Command, Ide, QuizCategory, Shortcut, Snippet, Tutorial, TypingItem } from './schema.ts';

const snippetFiles = import.meta.glob<Snippet[]>('/data/snippets/*.json', { eager: true, import: 'default' });
const commandFiles = import.meta.glob<Command[]>('/data/commands/*.json', { eager: true, import: 'default' });
const shortcutFiles = import.meta.glob<Shortcut[]>('/data/shortcuts/*.json', { eager: true, import: 'default' });
const tutorialFiles = import.meta.glob<Tutorial[]>('/data/tutorials/*.json', { eager: true, import: 'default' });
const quizFiles = import.meta.glob<QuizCategory>('/data/quiz/*.json', { eager: true, import: 'default' });

function byName<T>(files: Record<string, T[]>): Record<string, T[]> {
  return Object.fromEntries(
    Object.entries(files).map(([path, items]) => [path.replace(/^.*\/(.+)\.json$/, '$1'), items]),
  );
}

const typing: Record<string, TypingItem[]> = { ...byName(snippetFiles), ...byName(commandFiles) };
const shortcuts = byName(shortcutFiles);
const tutorials = byName(tutorialFiles);

/** Lessons of an IDE in learning order. */
export function bundledTutorials(ide: Ide): Tutorial[] {
  return [...(tutorials[ide] ?? [])].sort((a, b) => a.order - b.order);
}

export function bundledTypingItems(source: string): TypingItem[] {
  return typing[source] ?? [];
}

export function bundledShortcuts(ide: Ide): Shortcut[] {
  return shortcuts[ide] ?? [];
}

/** Quiz categories: the languages first, then the CFPT modules, each group by file name. */
export function bundledQuizCategories(): QuizCategory[] {
  const all = Object.keys(quizFiles).sort().map((path) => quizFiles[path]);
  return [...all.filter((c) => c.group === 'langage'), ...all.filter((c) => c.group === 'cfpt')];
}
