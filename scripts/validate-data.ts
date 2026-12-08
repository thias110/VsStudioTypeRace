// Validates every JSON file in data/. Run with: npm run validate-data
// Exits with code 1 on the first run that finds any error.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CATEGORIES,
  COMMAND_MODULES,
  IDES,
  SNIPPET_LANGUAGES,
  isLayoutSensitive,
  shortcutToString,
  validateCommand,
  validateShortcut,
  validateSnippet,
  validateQuizCategory,
  validateQuizQuestion,
  validateTutorial,
} from '../src/data/schema.ts';
import type { Shortcut, Tutorial } from '../src/data/schema.ts';

const DATA_DIR = join(import.meta.dirname, '..', 'data');
const MIN_SNIPPETS: Record<string, number> = { php: 40 };
const MIN_SNIPPETS_DEFAULT = 15;
const MIN_COMMANDS = 15;
const MIN_SHORTCUTS = 40;
const MIN_CATEGORIES = 5;
const MIN_TUTORIALS = 6;
/** A default quiz game has 10 questions. */
const MIN_QUIZ_QUESTIONS = 10;

let errorCount = 0;
const seenIds = new Map<string, string>();

function fail(file: string, message: string): void {
  errorCount++;
  console.error(`  x ${file} : ${message}`);
}

function load(relPath: string): unknown[] | null {
  const path = join(DATA_DIR, relPath);
  if (!existsSync(path)) {
    fail(relPath, 'fichier manquant');
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    fail(relPath, `JSON invalide : ${(e as Error).message}`);
    return null;
  }
  if (!Array.isArray(parsed)) {
    fail(relPath, 'le fichier doit contenir un tableau');
    return null;
  }
  return parsed;
}

function checkItems(relPath: string, items: unknown[], validate: (x: unknown) => string[]): void {
  items.forEach((item, i) => {
    const id = (item as { id?: unknown })?.id;
    const label = typeof id === 'string' ? id : `#${i}`;
    for (const err of validate(item)) fail(relPath, `${label} : ${err}`);
    if (typeof id === 'string') {
      const previous = seenIds.get(id);
      if (previous) fail(relPath, `${id} : id déjà utilisé dans ${previous}`);
      else seenIds.set(id, relPath);
    }
  });
}

function checkDifficulties(relPath: string, items: unknown[]): void {
  for (const d of [1, 2, 3]) {
    if (!items.some((x) => (x as { difficulty?: unknown })?.difficulty === d)) {
      fail(relPath, `aucun élément de difficulté ${d}`);
    }
  }
}

console.log('Extraits de code');
for (const lang of SNIPPET_LANGUAGES) {
  const rel = `snippets/${lang}.json`;
  const items = load(rel);
  if (!items) continue;
  const min = MIN_SNIPPETS[lang] ?? MIN_SNIPPETS_DEFAULT;
  checkItems(rel, items, (x) => validateSnippet(x, lang));
  checkDifficulties(rel, items);
  if (items.length < min) fail(rel, `${items.length} extraits, minimum ${min}`);
  console.log(`  ${rel} : ${items.length} extraits`);
}

console.log('Commandes');
for (const mod of COMMAND_MODULES) {
  const rel = `commands/${mod}.json`;
  const items = load(rel);
  if (!items) continue;
  checkItems(rel, items, (x) => validateCommand(x, mod));
  checkDifficulties(rel, items);
  if (items.length < MIN_COMMANDS) fail(rel, `${items.length} commandes, minimum ${MIN_COMMANDS}`);
  console.log(`  ${rel} : ${items.length} commandes`);
}

console.log('Raccourcis');
for (const ide of IDES) {
  const rel = `shortcuts/${ide}.json`;
  const items = load(rel);
  if (!items) continue;
  checkItems(rel, items, (x) => validateShortcut(x, ide));
  if (items.length < MIN_SHORTCUTS) fail(rel, `${items.length} raccourcis, minimum ${MIN_SHORTCUTS}`);

  const shortcuts = items as Shortcut[];
  const combos = new Map<string, string>();
  for (const s of shortcuts) {
    if (!Array.isArray(s.keys)) continue;
    const combo = shortcutToString(s);
    const other = combos.get(combo);
    if (other) fail(rel, `${s.id} : même combinaison (${combo}) que ${other}`);
    else combos.set(combo, s.id);
  }

  const perCategory = CATEGORIES.map((c) => [c, shortcuts.filter((s) => s.category === c).length] as const);
  const used = perCategory.filter(([, n]) => n > 0).length;
  if (used < MIN_CATEGORIES) fail(rel, `${used} catégories utilisées, minimum ${MIN_CATEGORIES}`);

  const capturable = shortcuts.filter((s) => s.browserCapturable === true).length;
  const layout = shortcuts.filter((s) => Array.isArray(s.keys) && isLayoutSensitive(s)).length;
  console.log(
    `  ${rel} : ${items.length} raccourcis (${capturable} capturables, ${layout} dépendants du clavier) — ` +
      perCategory.map(([c, n]) => `${c} ${n}`).join(', '),
  );
}

console.log('Tutoriels');
for (const ide of IDES) {
  const rel = `tutorials/${ide}.json`;
  const items = load(rel);
  if (!items) continue;
  const shortcutIds = new Set(((load(`shortcuts/${ide}.json`) ?? []) as Shortcut[]).map((s) => s.id));
  checkItems(rel, items, (x) => validateTutorial(x, ide, shortcutIds));
  if (items.length < MIN_TUTORIALS) fail(rel, `${items.length} leçons, minimum ${MIN_TUTORIALS}`);
  const orders = new Map<unknown, string>();
  for (const t of items as Tutorial[]) {
    const other = orders.get(t.order);
    if (other) fail(rel, `${t.id} : même order (${String(t.order)}) que ${other}`);
    else orders.set(t.order, t.id);
  }
  const taught = new Set((items as Tutorial[]).flatMap((t) => (Array.isArray(t.steps) ? t.steps.map((s) => s.shortcut) : [])));
  console.log(`  ${rel} : ${items.length} leçons, ${taught.size} raccourcis enseignés sur ${shortcutIds.size}`);
}

console.log('Quiz');
const quizDir = join(DATA_DIR, 'quiz');
const quizFiles = existsSync(quizDir) ? readdirSync(quizDir).filter((f) => f.endsWith('.json')).sort() : [];
if (quizFiles.length === 0) fail('quiz/', 'aucune catégorie');
let quizTotal = 0;
let quizUnsourced = 0;
for (const file of quizFiles) {
  const rel = `quiz/${file}`;
  const fileId = file.replace(/\.json$/, '');
  let cat: unknown;
  try {
    cat = JSON.parse(readFileSync(join(quizDir, file), 'utf8'));
  } catch (e) {
    fail(rel, `JSON invalide : ${(e as Error).message}`);
    continue;
  }
  for (const err of validateQuizCategory(cat, fileId)) fail(rel, err);
  const questions = (cat as { questions?: unknown }).questions;
  if (!Array.isArray(questions)) continue;
  checkItems(rel, questions, (x) => validateQuizQuestion(x, fileId));
  if (questions.length < MIN_QUIZ_QUESTIONS) fail(rel, `${questions.length} questions, minimum ${MIN_QUIZ_QUESTIONS}`);
  quizTotal += questions.length;
  quizUnsourced += questions.filter((q) => !(q as { source?: unknown })?.source).length;
}
console.log(`  ${quizFiles.length} catégories, ${quizTotal} questions (${quizUnsourced} non sourcées)`);

if (errorCount > 0) {
  console.error(`\n${errorCount} erreur(s).`);
  process.exit(1);
}
console.log('\nToutes les données sont valides.');
