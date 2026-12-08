// Types and validators for everything in data/.
// Shared by the app and by scripts/validate-data.ts (run directly by Node,
// so this file must only use erasable TypeScript syntax: no enums, no namespaces).

export const SNIPPET_LANGUAGES = [
  'php',
  'sql',
  'dockerfile',
  'yaml',
  'html-css',
  'csharp',
  'python',
  'javascript',
] as const;
export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

export const COMMAND_MODULES = ['git', 'bash', 'powershell'] as const;
export type CommandModule = (typeof COMMAND_MODULES)[number];

export const IDES = ['vscode', 'visualstudio'] as const;
export type Ide = (typeof IDES)[number];

export const CATEGORIES = [
  'édition',
  'navigation',
  'sélection multiple',
  'recherche/remplacement',
  'refactoring/debug',
  'fichiers/fenêtres',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type Difficulty = 1 | 2 | 3;

export interface Snippet {
  id: string;
  language: SnippetLanguage;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  code: string;
}

export interface Command {
  id: string;
  language: CommandModule;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  code: string;
  source: string;
}

/** Anything typed character by character: code snippets and command lines. */
export type TypingItem = Snippet | Command;

export interface Shortcut {
  id: string;
  ide: Ide;
  os: 'windows';
  keys: string[];
  chord?: string[];
  action: string;
  category: Category;
  difficulty: Difficulty;
  browserCapturable: boolean;
  source: string;
}

/** One shortcut taught by a tutorial lesson, with a tip on when to use it. */
export interface TutorialStep {
  shortcut: string;
  tip: string;
}

/** A guided lesson: a few related shortcuts explained, then drilled. */
export interface Tutorial {
  id: string;
  ide: Ide;
  /** Position in the learning path, 1 first. */
  order: number;
  title: string;
  /** What the user can do after the lesson, in one sentence. */
  goal: string;
  steps: TutorialStep[];
  /** Extra advice that is not a single shortcut (optional). */
  tips?: string[];
  source: string;
}

export const MODIFIERS = ['Ctrl', 'Shift', 'Alt'] as const;

export const NAMED_KEYS = [
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  'Escape',
  'Tab',
  'Space',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
];

/** Main keys whose position differs between a US keyboard and a Swiss French QWERTZ one. */
export const SYMBOL_KEYS = ['/', '`', '[', ']', '\\', ',', '.', ';', "'", '-', '='];

/**
 * Combinations a web page cannot intercept in Chrome / Edge on Windows,
 * either because the browser reserves them or because Windows handles them first.
 * F11 is listed out of caution (fullscreen). See data/README.md.
 */
export const BROWSER_RESERVED = [
  'Ctrl+N',
  'Ctrl+Shift+N',
  'Ctrl+T',
  'Ctrl+Shift+T',
  'Ctrl+W',
  'Ctrl+F4',
  'Ctrl+Shift+W',
  'Alt+F4',
  'Ctrl+Tab',
  'Ctrl+Shift+Tab',
  'Ctrl+PageUp',
  'Ctrl+PageDown',
  'Alt+Tab',
  'Ctrl+Shift+Escape',
  'F11',
];

export function comboToString(keys: readonly string[]): string {
  return keys.join('+');
}

export function shortcutToString(s: Pick<Shortcut, 'keys' | 'chord'>): string {
  return s.chord ? `${comboToString(s.keys)} ${comboToString(s.chord)}` : comboToString(s.keys);
}

export function shortcutSteps(s: Pick<Shortcut, 'keys' | 'chord'>): string[][] {
  return s.chord ? [s.keys, s.chord] : [s.keys];
}

export function isReservedByBrowser(s: Pick<Shortcut, 'keys' | 'chord'>): boolean {
  return shortcutSteps(s).some((step) => BROWSER_RESERVED.includes(comboToString(step)));
}

/** True when the shortcut uses a symbol key whose Swiss French equivalent is not documented. */
export function isLayoutSensitive(s: Pick<Shortcut, 'keys' | 'chord'>): boolean {
  return shortcutSteps(s).some((step) => SYMBOL_KEYS.includes(step[step.length - 1]));
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PRINTABLE_ASCII_RE = /^[\x20-\x7E\n]*$/;
const MAX_LINES = 30;
const MAX_CHARS = 1200;
const MAX_LINE_LENGTH = 100;

export const COMMAND_SOURCES: Record<CommandModule, string[]> = {
  git: ['https://git-scm.com/docs/'],
  bash: ['https://manpages.ubuntu.com/', 'https://www.gnu.org/software/bash/manual/'],
  powershell: ['https://learn.microsoft.com/'],
};

export const SHORTCUT_SOURCES: Record<Ide, string[]> = {
  vscode: ['https://code.visualstudio.com/'],
  visualstudio: ['https://learn.microsoft.com/'],
};

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function checkFields(x: Obj, allowed: string[], required: string[], errors: string[]): void {
  for (const k of required) if (!(k in x)) errors.push(`champ manquant : ${k}`);
  for (const k of Object.keys(x)) if (!allowed.includes(k)) errors.push(`champ inconnu : ${k}`);
}

function checkCommon(x: Obj, errors: string[]): void {
  if (typeof x.id !== 'string' || !ID_RE.test(x.id)) errors.push(`id invalide : ${String(x.id)}`);
  if (typeof x.title !== 'string' || x.title.trim() === '') errors.push('title vide');
  if (x.difficulty !== 1 && x.difficulty !== 2 && x.difficulty !== 3) {
    errors.push(`difficulty doit valoir 1, 2 ou 3 (reçu ${String(x.difficulty)})`);
  }
  if (
    !Array.isArray(x.tags) ||
    x.tags.length < 1 ||
    x.tags.length > 5 ||
    !x.tags.every((t) => typeof t === 'string' && t === t.toLowerCase() && t.trim() !== '')
  ) {
    errors.push('tags : 1 à 5 chaînes en minuscules');
  }
}

/** Rules shared by every text the user has to type. */
export function checkTypingText(code: unknown, indentUnit: number): string[] {
  const errors: string[] = [];
  if (typeof code !== 'string' || code === '') return ['code vide'];
  if (!PRINTABLE_ASCII_RE.test(code)) {
    const bad = [...code].find((c) => !PRINTABLE_ASCII_RE.test(c)) ?? '';
    errors.push(`caractère non ASCII ou interdit : ${JSON.stringify(bad)}`);
  }
  if (code.length > MAX_CHARS) errors.push(`trop long : ${code.length} caractères (max ${MAX_CHARS})`);
  const lines = code.split('\n');
  if (lines.length > MAX_LINES) errors.push(`trop de lignes : ${lines.length} (max ${MAX_LINES})`);
  if (lines[0].trim() === '' || lines[lines.length - 1].trim() === '') {
    errors.push('ligne vide en début ou en fin');
  }
  lines.forEach((line, i) => {
    const n = i + 1;
    if (line.length > MAX_LINE_LENGTH) errors.push(`ligne ${n} : ${line.length} caractères (max ${MAX_LINE_LENGTH})`);
    if (/\s$/.test(line)) errors.push(`ligne ${n} : espace en fin de ligne`);
    const indent = line.length - line.trimStart().length;
    const isDocblockContinuation = line.trimStart().startsWith('*');
    if (line.trim() !== '' && indent % indentUnit !== 0 && !isDocblockContinuation) {
      errors.push(`ligne ${n} : indentation de ${indent} espaces (multiple de ${indentUnit} attendu)`);
    }
  });
  return errors;
}

function snippetDifficultyFromLines(lineCount: number): Difficulty {
  if (lineCount <= 4) return 1;
  if (lineCount <= 12) return 2;
  return 3;
}

function commandDifficultyFromLength(length: number): Difficulty {
  if (length <= 25) return 1;
  if (length <= 60) return 2;
  return 3;
}

export function validateSnippet(x: unknown, language: SnippetLanguage): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  checkFields(x, ['id', 'language', 'title', 'difficulty', 'tags', 'code'], ['id', 'language', 'title', 'difficulty', 'tags', 'code'], errors);
  checkCommon(x, errors);
  if (x.language !== language) errors.push(`language "${String(x.language)}" au lieu de "${language}"`);
  if (typeof x.id === 'string' && !x.id.startsWith(`${language}-`)) errors.push(`id doit commencer par "${language}-"`);
  const indentUnit = language === 'yaml' || language === 'html-css' ? 2 : 4;
  errors.push(...checkTypingText(x.code, indentUnit));
  if (typeof x.code === 'string') {
    const expected = snippetDifficultyFromLines(x.code.split('\n').length);
    if (x.difficulty !== expected) {
      errors.push(`difficulty ${String(x.difficulty)} mais ${x.code.split('\n').length} lignes (attendu ${expected})`);
    }
  }
  return errors;
}

export function validateCommand(x: unknown, module: CommandModule): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  const fields = ['id', 'language', 'title', 'difficulty', 'tags', 'code', 'source'];
  checkFields(x, fields, fields, errors);
  checkCommon(x, errors);
  if (x.language !== module) errors.push(`language "${String(x.language)}" au lieu de "${module}"`);
  if (typeof x.id === 'string' && !x.id.startsWith(`${module}-`)) errors.push(`id doit commencer par "${module}-"`);
  errors.push(...checkTypingText(x.code, 4));
  if (typeof x.code === 'string') {
    if (x.code.includes('\n')) errors.push('une commande tient sur une seule ligne');
    const expected = commandDifficultyFromLength(x.code.length);
    if (x.difficulty !== expected) {
      errors.push(`difficulty ${String(x.difficulty)} mais ${x.code.length} caractères (attendu ${expected})`);
    }
  }
  if (typeof x.source !== 'string' || !COMMAND_SOURCES[module].some((p) => (x.source as string).startsWith(p))) {
    errors.push(`source hors documentation officielle : ${String(x.source)}`);
  }
  return errors;
}

function validateCombo(step: unknown, label: string): string[] {
  if (!Array.isArray(step) || step.length === 0 || !step.every((k) => typeof k === 'string')) {
    return [`${label} : tableau de touches attendu`];
  }
  const errors: string[] = [];
  const main = step[step.length - 1] as string;
  const mods = step.slice(0, -1) as string[];
  const isMainKey = /^[A-Z0-9]$/.test(main) || NAMED_KEYS.includes(main) || SYMBOL_KEYS.includes(main);
  if (!isMainKey) errors.push(`${label} : touche principale inconnue "${main}"`);
  const order = mods.map((m) => (MODIFIERS as readonly string[]).indexOf(m));
  if (order.some((i) => i === -1)) errors.push(`${label} : modificateur inconnu dans ${JSON.stringify(mods)}`);
  else if (order.some((v, i) => i > 0 && v <= order[i - 1])) {
    errors.push(`${label} : modificateurs à ranger dans l'ordre Ctrl, Shift, Alt`);
  }
  return errors;
}

export function validateShortcut(x: unknown, ide: Ide): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  const required = ['id', 'ide', 'os', 'keys', 'action', 'category', 'difficulty', 'browserCapturable', 'source'];
  checkFields(x, [...required, 'chord'], required, errors);
  if (typeof x.id !== 'string' || !ID_RE.test(x.id) || !x.id.startsWith(`${ide}-`)) {
    errors.push(`id invalide ou sans préfixe "${ide}-" : ${String(x.id)}`);
  }
  if (x.ide !== ide) errors.push(`ide "${String(x.ide)}" au lieu de "${ide}"`);
  if (x.os !== 'windows') errors.push(`os "${String(x.os)}" (seul "windows" est prévu)`);
  errors.push(...validateCombo(x.keys, 'keys'));
  if ('chord' in x) errors.push(...validateCombo(x.chord, 'chord'));
  if (typeof x.action !== 'string' || x.action.trim() === '') errors.push('action vide');
  if (!(CATEGORIES as readonly unknown[]).includes(x.category)) errors.push(`catégorie inconnue : ${String(x.category)}`);
  if (x.difficulty !== 1 && x.difficulty !== 2 && x.difficulty !== 3) errors.push('difficulty doit valoir 1, 2 ou 3');
  if (typeof x.browserCapturable !== 'boolean') errors.push('browserCapturable doit être un booléen');
  if (typeof x.source !== 'string' || !SHORTCUT_SOURCES[ide].some((p) => (x.source as string).startsWith(p))) {
    errors.push(`source hors documentation officielle : ${String(x.source)}`);
  }
  if (errors.length === 0) {
    const s = x as unknown as Shortcut;
    const reserved = isReservedByBrowser(s);
    if (reserved && s.browserCapturable) errors.push(`${shortcutToString(s)} est réservé par le navigateur : browserCapturable doit valoir false`);
    if (!reserved && !s.browserCapturable) errors.push(`${shortcutToString(s)} n'est pas dans BROWSER_RESERVED : browserCapturable doit valoir true`);
  }
  return errors;
}

const MIN_TUTORIAL_STEPS = 2;
const MAX_TUTORIAL_STEPS = 8;
const MAX_TUTORIAL_TIPS = 4;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * A tutorial only references shortcuts that exist in data/shortcuts/<ide>.json,
 * so every key it teaches already has an official source.
 */
export function validateTutorial(x: unknown, ide: Ide, shortcutIds: ReadonlySet<string>): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  const required = ['id', 'ide', 'order', 'title', 'goal', 'steps', 'source'];
  checkFields(x, [...required, 'tips'], required, errors);
  if (typeof x.id !== 'string' || !ID_RE.test(x.id) || !x.id.startsWith(`${ide}-tuto-`)) {
    errors.push(`id invalide ou sans préfixe "${ide}-tuto-" : ${String(x.id)}`);
  }
  if (x.ide !== ide) errors.push(`ide "${String(x.ide)}" au lieu de "${ide}"`);
  if (typeof x.order !== 'number' || !Number.isInteger(x.order) || x.order < 1) errors.push('order doit être un entier >= 1');
  if (!isNonEmptyString(x.title)) errors.push('title vide');
  if (!isNonEmptyString(x.goal)) errors.push('goal vide');
  if (!Array.isArray(x.steps) || x.steps.length < MIN_TUTORIAL_STEPS || x.steps.length > MAX_TUTORIAL_STEPS) {
    errors.push(`steps : ${MIN_TUTORIAL_STEPS} à ${MAX_TUTORIAL_STEPS} étapes`);
  } else {
    const seen = new Set<string>();
    x.steps.forEach((step: unknown, i: number) => {
      const n = i + 1;
      if (!isObj(step)) {
        errors.push(`étape ${n} : pas un objet`);
        return;
      }
      checkFields(step, ['shortcut', 'tip'], ['shortcut', 'tip'], errors);
      if (typeof step.shortcut !== 'string' || !shortcutIds.has(step.shortcut)) {
        errors.push(`étape ${n} : raccourci inconnu dans ${ide} : ${String(step.shortcut)}`);
      } else if (seen.has(step.shortcut)) {
        errors.push(`étape ${n} : raccourci ${step.shortcut} déjà dans la leçon`);
      } else {
        seen.add(step.shortcut);
      }
      if (!isNonEmptyString(step.tip)) errors.push(`étape ${n} : tip vide`);
    });
  }
  if ('tips' in x && (!Array.isArray(x.tips) || x.tips.length > MAX_TUTORIAL_TIPS || !x.tips.every(isNonEmptyString))) {
    errors.push(`tips : au plus ${MAX_TUTORIAL_TIPS} textes non vides`);
  }
  if (typeof x.source !== 'string' || !SHORTCUT_SOURCES[ide].some((p) => (x.source as string).startsWith(p))) {
    errors.push(`source hors documentation officielle : ${String(x.source)}`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Quiz (data/quiz/<id>.json, one category per file)
// ---------------------------------------------------------------------------

export const QUIZ_GROUPS = ['langage', 'cfpt'] as const;
export type QuizGroup = (typeof QUIZ_GROUPS)[number];

export interface QuizQuestion {
  id: string;
  question: string;
  /** Code shown under the question (optional). */
  code?: string;
  /** Multiple choice: the right answer first, then the wrong ones (shuffled when asked). */
  answers?: string[];
  /** Typed answer: the answer shown at the reveal, then the accepted variants. */
  typed?: string[];
  /** Optional for the quiz (the imported questions have none: shown as "non sourcée"). */
  source?: string;
}

export interface QuizCategory {
  id: string;
  name: string;
  group: QuizGroup;
  /** Colour of the category badge, #rrggbb. */
  color: string;
  /** Short label of a CFPT module (e.g. "M114"). */
  badge?: string;
  questions: QuizQuestion[];
}

const QUIZ_QUESTION_MAX = 300;
const QUIZ_ANSWER_MAX = 150;
const QUIZ_CODE_MAX = 1200;
const QUIZ_TYPED_MAX = 60;
const QUIZ_BADGE_MAX = 8;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isBoundedText(x: unknown, max: number): x is string {
  return typeof x === 'string' && x.trim() !== '' && x.length <= max;
}

/** Same rule as normalizeAnswer in src/engine/quiz.ts: a typed answer must keep a letter or digit. */
function typedKey(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
}

export function validateQuizQuestion(x: unknown, categoryId: string): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  checkFields(x, ['id', 'question', 'code', 'answers', 'typed', 'source'], ['id', 'question'], errors);
  if (typeof x.id !== 'string' || !ID_RE.test(x.id) || !x.id.startsWith(`quiz-${categoryId}-`)) {
    errors.push(`id invalide ou sans préfixe "quiz-${categoryId}-" : ${String(x.id)}`);
  }
  if (!isBoundedText(x.question, QUIZ_QUESTION_MAX)) errors.push(`question vide ou de plus de ${QUIZ_QUESTION_MAX} caractères`);
  if ('code' in x && !isBoundedText(x.code, QUIZ_CODE_MAX)) errors.push(`code vide ou de plus de ${QUIZ_CODE_MAX} caractères`);
  if ('answers' in x === 'typed' in x) errors.push('il faut soit answers (choix), soit typed (réponse tapée)');
  if ('answers' in x) {
    const a = x.answers;
    if (!Array.isArray(a) || a.length < 2 || a.length > 6 || !a.every((s) => isBoundedText(s, QUIZ_ANSWER_MAX))) {
      errors.push(`answers : 2 à 6 réponses non vides de ${QUIZ_ANSWER_MAX} caractères au plus`);
    } else if (new Set(a).size !== a.length) {
      errors.push('answers : réponses en double');
    }
  }
  if ('typed' in x) {
    const t = x.typed;
    if (!Array.isArray(t) || t.length < 1 || t.length > 10 || !t.every((s) => isBoundedText(s, QUIZ_TYPED_MAX) && typedKey(s) !== '')) {
      errors.push(`typed : 1 à 10 réponses de ${QUIZ_TYPED_MAX} caractères au plus, avec au moins une lettre ou un chiffre`);
    }
  }
  if ('source' in x && (typeof x.source !== 'string' || !/^https:\/\/\S+$/.test(x.source))) {
    errors.push(`source : URL https attendue (reçu ${String(x.source)})`);
  }
  return errors;
}

/** Checks the category itself; the questions are checked one by one with validateQuizQuestion. */
export function validateQuizCategory(x: unknown, fileId: string): string[] {
  if (!isObj(x)) return ['pas un objet'];
  const errors: string[] = [];
  checkFields(x, ['id', 'name', 'group', 'color', 'badge', 'questions'], ['id', 'name', 'group', 'color', 'questions'], errors);
  if (x.id !== fileId || !ID_RE.test(fileId)) errors.push(`id "${String(x.id)}" différent du nom du fichier "${fileId}"`);
  if (!isBoundedText(x.name, 80)) errors.push('name vide ou trop long');
  if (!(QUIZ_GROUPS as readonly unknown[]).includes(x.group)) errors.push(`group doit valoir ${QUIZ_GROUPS.join(' ou ')}`);
  if (typeof x.color !== 'string' || !COLOR_RE.test(x.color)) errors.push(`color : #rrggbb attendu (reçu ${String(x.color)})`);
  if ('badge' in x && !isBoundedText(x.badge, QUIZ_BADGE_MAX)) errors.push(`badge vide ou de plus de ${QUIZ_BADGE_MAX} caractères`);
  if (!Array.isArray(x.questions)) errors.push('questions doit être un tableau');
  return errors;
}
