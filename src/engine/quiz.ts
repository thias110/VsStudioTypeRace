// Rules of the quiz ("battle" taken from CodeDuel): modes, questions, answers, points, jokers.
// Pure: no DOM, no storage, no network. Used by the solo screen and by the multiplayer server
// (src/net/quiz-game.ts), so only erasable TypeScript syntax here.

export const QUIZ_MODE_IDS = ['classic', 'blitz', 'sudden', 'marathon'] as const;
export type QuizModeId = (typeof QUIZ_MODE_IDS)[number];

export interface QuizModeRules {
  id: QuizModeId;
  /** Time to answer one question. */
  questionMs: number;
  /** How long the answer stays on screen before the next question. */
  revealMs: number;
  /** Factor of the speed bonus. */
  speed: number;
  /** A wrong answer (or none) eliminates the player; the last one standing wins. */
  suddenDeath: boolean;
  /** Number of questions = requested count × this factor (capped by the bank). */
  countFactor: number;
}

export const QUIZ_MODES: Record<QuizModeId, QuizModeRules> = {
  classic: { id: 'classic', questionMs: 15_000, revealMs: 3200, speed: 1, suddenDeath: false, countFactor: 1 },
  blitz: { id: 'blitz', questionMs: 7000, revealMs: 2200, speed: 1.6, suddenDeath: false, countFactor: 1 },
  sudden: { id: 'sudden', questionMs: 15_000, revealMs: 3200, speed: 1, suddenDeath: true, countFactor: 1 },
  marathon: { id: 'marathon', questionMs: 25_000, revealMs: 4200, speed: 0.6, suddenDeath: false, countFactor: 2 },
};

export function isQuizModeId(x: unknown): x is QuizModeId {
  return typeof x === 'string' && (QUIZ_MODE_IDS as readonly string[]).includes(x);
}

export const JOKER_IDS = ['fifty', 'hint', 'x2', 'freeze'] as const;
export type JokerId = (typeof JOKER_IDS)[number];

export function isJokerId(x: unknown): x is JokerId {
  return typeof x === 'string' && (JOKER_IDS as readonly string[]).includes(x);
}

/** Extra time given by the "+5 s" joker. */
export const FREEZE_BONUS_MS = 5000;
export const BASE_POINTS = 500;
export const SPEED_POINTS = 500;
/** Longest typed answer kept. */
export const TYPED_ANSWER_MAX_LENGTH = 60;
/** Question counts offered for a game. */
export const QUIZ_COUNTS = [5, 10, 15, 20] as const;
export const DEFAULT_QUIZ_COUNT = 10;

/** Pseudo-categories: every question, or every CFPT module. */
export const QUIZ_MIX_ALL = 'mix';
export const QUIZ_MIX_CFPT = 'mix-cfpt';

/** Questions of a category choice: one category, or a mix. Unknown id: none. */
export function quizPool<Q>(categories: readonly { id: string; group: string; questions: readonly Q[] }[], choice: string): Q[] {
  if (choice === QUIZ_MIX_ALL) return categories.flatMap((c) => c.questions);
  if (choice === QUIZ_MIX_CFPT) return categories.filter((c) => c.group === 'cfpt').flatMap((c) => c.questions);
  return [...(categories.find((c) => c.id === choice)?.questions ?? [])];
}

/** Category of a question, from its id ("quiz-<category>-<n>", or "quiz-<category>-gen-<yyyymmdd>-<n>" when generated). */
export function quizCategoryOf(questionId: string): string {
  return questionId.replace(/^quiz-/, '').replace(/-gen-\d{8}-\d+$/, '').replace(/-\d+$/, '');
}

/** A question as stored in data/quiz/ (the right answer is the first of `answers`). */
export interface QuizSourceQuestion {
  id: string;
  question: string;
  code?: string;
  /** Multiple choice: right answer first, then the wrong ones. */
  answers?: readonly string[];
  /** Typed answer: the answer shown at the reveal, then the accepted variants. */
  typed?: readonly string[];
  source?: string;
}

/** A question ready to be asked: options shuffled, right answer known only here. */
export type PreparedQuestion =
  | { kind: 'choice'; id: string; question: string; code: string; options: string[]; correct: number }
  | { kind: 'typed'; id: string; question: string; code: string; display: string; accepted: string[] };

/** Shuffled copy (Fisher-Yates) with the given generator. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Lower case, no accents, no spaces and no punctuation: "Hello, Wörld !" → "helloworld". */
export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

export function prepareQuestion(q: QuizSourceQuestion, random: () => number): PreparedQuestion {
  const base = { id: q.id, question: q.question, code: q.code ?? '' };
  if (q.typed && q.typed.length > 0) {
    return { ...base, kind: 'typed', display: q.typed[0], accepted: q.typed.map(normalizeAnswer).filter((a) => a !== '') };
  }
  const answers = q.answers ?? [];
  const order = shuffle(answers.map((_, i) => i), random);
  return { ...base, kind: 'choice', options: order.map((i) => answers[i]), correct: order.indexOf(0) };
}

/** Questions of a game: the requested count, doubled in Marathon, never more than the bank. */
export function questionCount(mode: QuizModeId, requested: number, available: number): number {
  return Math.max(0, Math.min(available, Math.floor(requested) * QUIZ_MODES[mode].countFactor));
}

export function pickQuestions(pool: readonly QuizSourceQuestion[], mode: QuizModeId, requested: number, random: () => number): PreparedQuestion[] {
  return shuffle(pool, random)
    .slice(0, questionCount(mode, requested, pool.length))
    .map((q) => prepareQuestion(q, random));
}

/** What a player sent: an option index or a text, and the time taken since the question appeared. */
export type QuizAnswer = { choice: number; ms: number } | { text: string; ms: number };

export function isCorrect(q: PreparedQuestion, answer: QuizAnswer | null | undefined): boolean {
  if (!answer) return false;
  if (q.kind === 'choice') return 'choice' in answer && answer.choice === q.correct;
  return 'text' in answer && q.accepted.includes(normalizeAnswer(answer.text.slice(0, TYPED_ANSWER_MAX_LENGTH)));
}

/** Time allowed for a question, with the "+5 s" joker or not. */
export function timeLimitMs(mode: QuizModeId, frozen: boolean): number {
  return QUIZ_MODES[mode].questionMs + (frozen ? FREEZE_BONUS_MS : 0);
}

/**
 * Points of a right answer: 500 + up to 500 × the mode's speed factor, less the faster you
 * answer; × 2 with the joker. A wrong answer is worth 0.
 */
export function scoreAnswer(mode: QuizModeId, correct: boolean, ms: number, frozen: boolean, doubled: boolean): number {
  if (!correct) return 0;
  const limit = timeLimitMs(mode, frozen);
  const t = Math.min(Math.max(Number.isFinite(ms) ? ms : limit, 0), limit);
  const pts = BASE_POINTS + Math.round(SPEED_POINTS * QUIZ_MODES[mode].speed * (1 - t / limit));
  return doubled ? pts * 2 : pts;
}

export interface PlayerTurn {
  answer: QuizAnswer | null;
  doubled: boolean;
  frozen: boolean;
  /** Already out (Mort subite). */
  eliminated: boolean;
}

export interface TurnResult {
  correct: boolean;
  points: number;
  /** Eliminated by this question. */
  eliminatedNow: boolean;
}

export function resolveTurn(q: PreparedQuestion, mode: QuizModeId, turn: PlayerTurn): TurnResult {
  if (turn.eliminated) return { correct: false, points: 0, eliminatedNow: false };
  const correct = isCorrect(q, turn.answer);
  const ms = turn.answer?.ms ?? Infinity;
  return {
    correct,
    points: scoreAnswer(mode, correct, ms, turn.frozen, turn.doubled),
    eliminatedNow: !correct && QUIZ_MODES[mode].suddenDeath,
  };
}

/**
 * True when no further question is asked: all were asked, or in Mort subite one survivor is
 * left among several players (nobody, when playing alone).
 */
export function isGameOver(mode: QuizModeId, asked: number, total: number, players: number, alive: number): boolean {
  if (QUIZ_MODES[mode].suddenDeath && ((players >= 2 && alive <= 1) || (players === 1 && alive === 0))) return true;
  return asked >= total;
}

/** "50/50" removes 2 wrong options, "Indice" 1 (multiple choice); indexes in display order. */
export function jokerRemovals(q: PreparedQuestion, joker: 'fifty' | 'hint', random: () => number): number[] {
  if (q.kind !== 'choice') return [];
  const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correct);
  return shuffle(wrong, random)
    .slice(0, joker === 'fifty' ? 2 : 1)
    .sort((a, b) => a - b);
}

/** "Indice" on a typed answer: first letter, then a dot per letter; spaces kept. */
export function hintMask(display: string): { mask: string; letters: number } {
  const first = display.slice(0, 1).toUpperCase();
  return { mask: first + display.slice(1).replace(/\S/g, '•'), letters: display.replace(/\s/g, '').length };
}

/** "50/50" needs options; the other jokers work on every question. */
export function jokerApplies(joker: JokerId, q: Pick<PreparedQuestion, 'kind'>): boolean {
  return joker !== 'fifty' || q.kind === 'choice';
}

export interface Scored {
  id: string;
  name: string;
  score: number;
}

/** Best score first; equal scores share a rank (1, 1, 3), then by name. */
export function quizStandings<T extends Scored>(players: readonly T[]): (T & { rank: number })[] {
  const list = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return list.map((p) => ({ ...p, rank: 1 + list.filter((o) => o.score > p.score).length }));
}

export interface QuizRecord {
  category: string;
  mode: QuizModeId;
  score: number;
  /** Date of the game that set it. */
  date: string;
}

/**
 * Best solo score per category and mode (multiplayer games do not count: the rhythm is not the
 * player's). Highest first; for an equal score the first game to reach it is kept.
 */
export function quizRecords(results: readonly { category: string; mode: QuizModeId; score: number; date: string; multi?: unknown }[]): QuizRecord[] {
  const best = new Map<string, QuizRecord>();
  for (const r of results) {
    if (r.multi !== undefined) continue;
    const key = `${r.category}|${r.mode}`;
    const old = best.get(key);
    if (!old || r.score > old.score) best.set(key, { category: r.category, mode: r.mode, score: r.score, date: r.date });
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
}
