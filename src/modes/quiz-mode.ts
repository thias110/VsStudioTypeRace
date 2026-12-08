// Quiz screen (#/quiz), solo: choose a category, a mode and a number of questions, then answer
// against the clock with four jokers. Rules in src/engine/quiz.ts, question display in
// quiz-board.ts. Results are kept apart from the typing sessions (repository.saveQuizResult).
import type { QuizCategory, QuizQuestion } from '../data/schema.ts';
import {
  DEFAULT_QUIZ_COUNT,
  FREEZE_BONUS_MS,
  JOKER_IDS,
  QUIZ_COUNTS,
  QUIZ_MIX_ALL,
  QUIZ_MIX_CFPT,
  QUIZ_MODES,
  QUIZ_MODE_IDS,
  hintMask,
  isGameOver,
  jokerApplies,
  jokerRemovals,
  pickQuestions,
  quizCategoryOf,
  quizPool,
  resolveTurn,
  timeLimitMs,
} from '../engine/quiz.ts';
import type { JokerId, PreparedQuestion, QuizAnswer, QuizModeId, QuizRecord } from '../engine/quiz.ts';
import { DAILY_QUIZ_QUESTIONS, pickDailyQuiz, quizStreak } from '../engine/daily.ts';
import { localDayKey } from '../engine/day.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { QuizResult } from '../storage/repository.ts';
import { append, clear, formatDate, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { QUIZ_GROUP_LABELS, QUIZ_MODE_LABELS, SAVE_FAILED_MESSAGE } from '../ui/labels.ts';
import { codeLanguageOf, createQuizBoard } from './quiz-board.ts';
import type { QuizBoard } from './quiz-board.ts';

/** Name of a category choice (a category or a mix). */
export function quizChoiceName(categories: readonly QuizCategory[], choice: string): string {
  if (choice === QUIZ_MIX_ALL) return 'Tout mélangé';
  if (choice === QUIZ_MIX_CFPT) return 'Révision CFPT (tous les modules)';
  return categories.find((c) => c.id === choice)?.name ?? choice;
}

/** <select> of the categories: the two mixes, then one group per kind. */
export function categorySelect(categories: readonly QuizCategory[], current: string, onChange: (v: string) => void, id: string): HTMLSelectElement {
  const select = h('select', { class: 'form-select', id, onchange: () => onChange(select.value) });
  append(
    select,
    h('optgroup', { label: 'Mélanges' }, h('option', { value: QUIZ_MIX_ALL }, quizChoiceName(categories, QUIZ_MIX_ALL)), h('option', { value: QUIZ_MIX_CFPT }, quizChoiceName(categories, QUIZ_MIX_CFPT))),
  );
  for (const group of ['langage', 'cfpt'] as const) {
    const list = categories.filter((c) => c.group === group);
    if (list.length) append(select, h('optgroup', { label: QUIZ_GROUP_LABELS[group] }, ...list.map((c) => h('option', { value: c.id }, `${c.name} (${c.questions.length})`))));
  }
  select.value = current;
  return select;
}

/** Radio buttons drawn as Bootstrap buttons (.btn-check): real radios for the keyboard and screen readers. */
export function radioButtons<T extends string | number>(
  name: string,
  legend: string,
  options: readonly { value: T; label: string; detail?: string }[],
  current: T,
  onPick: (v: T) => void,
  layout: 'cards' | 'group',
): HTMLFieldSetElement {
  const box = h('div', { class: layout === 'cards' ? 'row g-2' : 'btn-group', role: layout === 'group' ? 'group' : undefined });
  for (const o of options) {
    const id = `${name}-${o.value}`;
    const input = h('input', { type: 'radio', class: 'btn-check', name, id, value: String(o.value), autocomplete: 'off', checked: o.value === current, onchange: () => onPick(o.value) });
    const label = h(
      'label',
      { class: `btn btn-outline-ink${layout === 'cards' ? ' w-100 h-100 text-start quiz-mode-card' : ''}`, for: id },
      layout === 'cards' ? h('strong', { class: 'd-block' }, o.label) : o.label,
      o.detail ? h('small', { class: 'd-block' }, o.detail) : null,
    );
    if (layout === 'cards') append(box, h('div', { class: 'col-12 col-sm-6 col-lg-3' }, input, label));
    else append(box, input, label);
  }
  return h('fieldset', { class: 'mb-3' }, h('legend', { class: 'form-label fs-6 fw-semibold' }, legend), box);
}

interface Game {
  id: string;
  choice: string;
  mode: QuizModeId;
  questions: PreparedQuestion[];
  /** Source questions by id (for the category and the source link). */
  sources: Map<string, QuizQuestion>;
  index: number;
  score: number;
  correct: number;
  streak: number;
  bestStreak: number;
  jokers: Set<JokerId>;
  doubled: boolean;
  frozen: boolean;
  out: boolean;
  /** Day key when this is the challenge of the day. */
  daily?: string;
}

export function renderQuizMode(root: HTMLElement): Cleanup {
  const prefs = repository().getPreferences().quiz ?? {};
  let choice = prefs.category ?? QUIZ_MIX_ALL;
  let mode: QuizModeId = prefs.mode ?? 'classic';
  let count = prefs.count ?? DEFAULT_QUIZ_COUNT;
  let categories: QuizCategory[] = [];
  let records: QuizRecord[] = [];
  const dailyBox = h('section', { class: 'quiz-daily', 'aria-labelledby': 'quiz-daily-title' });
  const recordsBox = h('section', { class: 'quiz-records mt-5', 'aria-labelledby': 'quiz-records-title' });
  let game: Game | null = null;
  let board: QuizBoard | null = null;
  let next: number | undefined;
  let alive = true;

  const setup = h('section', { class: 'quiz-setup', 'aria-label': 'Réglages du quiz' });
  const play = h('section', { class: 'quiz-play', hidden: true });
  const result = h('section', { class: 'quiz-result', hidden: true, 'aria-live': 'polite' });
  clear(root);
  append(
    root,
    h(
      'header',
      { class: 'mode-header' },
      h('h1', {}, 'Quiz'),
      h('p', { class: 'intro' }, 'Des questions à choix multiple sur les langages et les modules du CFPT, contre la montre. Touches 1 à 4 (ou A à D) pour répondre.'),
    ),
    dailyBox,
    setup,
    play,
    result,
    recordsBox,
  );

  function savePrefs(): void {
    repository().setPreferences({ quiz: { category: choice, mode, count } });
  }

  function categoryOf(questionId: string): QuizCategory | undefined {
    return categories.find((c) => c.id === quizCategoryOf(questionId));
  }

  // ----- setup -----
  function renderSetup(): void {
    clear(setup);
    if (!categories.some((c) => c.id === choice) && choice !== QUIZ_MIX_ALL && choice !== QUIZ_MIX_CFPT) choice = QUIZ_MIX_ALL;
    const available = quizPool(categories, choice).length;
    const start = h('button', { type: 'button', class: 'btn btn-ink btn-lg', onclick: () => startGame() }, 'Commencer');
    start.disabled = available === 0;
    append(
      setup,
      h('div', { class: 'mb-3 quiz-field' }, h('label', { class: 'form-label fw-semibold', for: 'quiz-category' }, 'Catégorie'), categorySelect(categories, choice, (v) => {
        choice = v;
        savePrefs();
        renderSetup();
      }, 'quiz-category')),
      radioButtons('quiz-mode', 'Mode', QUIZ_MODE_IDS.map((m) => ({ value: m, label: QUIZ_MODE_LABELS[m].name, detail: QUIZ_MODE_LABELS[m].rule })), mode, (v) => {
        mode = v;
        savePrefs();
      }, 'cards'),
      radioButtons('quiz-count', 'Nombre de questions', QUIZ_COUNTS.map((n) => ({ value: n, label: String(n) })), count, (v) => {
        count = v;
        savePrefs();
      }, 'group'),
      h('p', { class: 'small text-body-secondary' }, `${available} question${available > 1 ? 's' : ''} dans cette sélection. Jokers (une fois chacun) : 50/50, Indice, Points ×2, +5 s.`),
      start,
    );
  }

  // ----- records and challenge of the day -----
  async function loadRecords(): Promise<void> {
    records = await repository().getQuizRecords();
    const results = await repository().listQuizResults();
    if (!alive) return;
    renderRecords();
    renderDaily(results);
  }

  function renderDaily(results: readonly QuizResult[]): void {
    clear(dailyBox);
    const today = localDayKey(new Date());
    const plan = pickDailyQuiz(today, categories);
    dailyBox.hidden = plan === null;
    if (!plan) return;
    const run = quizStreak(results, today);
    append(
      dailyBox,
      h('div', {}, h('h2', { id: 'quiz-daily-title', class: 'h5 mb-1' }, 'Défi du jour'), h('p', { class: 'mb-0' }, `${plan.category.name} · ${DAILY_QUIZ_QUESTIONS} questions, les mêmes pour tout le monde aujourd'hui (mode Classique).`)),
      h(
        'p',
        { class: 'mb-0 quiz-daily-state' },
        run.activeToday ? h('span', { class: 'badge ok' }, 'Fait aujourd\'hui') : h('span', { class: 'badge' }, 'À faire'),
        ` Série : ${run.current} jour${run.current > 1 ? 's' : ''}${run.best > run.current ? ` (record ${run.best})` : ''}`,
      ),
      h('button', { type: 'button', class: 'btn btn-ink', onclick: () => startGame({ day: today, choice: plan.category.id, questions: plan.questions }) }, run.activeToday ? 'Rejouer le défi' : 'Jouer le défi'),
    );
  }

  function renderRecords(): void {
    clear(recordsBox);
    append(recordsBox, h('h2', { id: 'quiz-records-title' }, 'Mes records'));
    if (records.length === 0) {
      append(recordsBox, h('p', { class: 'text-body-secondary' }, 'Termine une partie solo pour établir ton premier record (meilleur score par catégorie et par mode).'));
      return;
    }
    const table = h(
      'table',
      { class: 'table table-sm quiz-records-table' },
      h('caption', { class: 'visually-hidden' }, 'Meilleur score solo par catégorie et par mode'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Catégorie'), h('th', { scope: 'col' }, 'Mode'), h('th', { scope: 'col', class: 'text-end' }, 'Record'), h('th', { scope: 'col' }, 'Date'))),
      h(
        'tbody',
        {},
        ...records.map((r) =>
          h('tr', {}, h('td', {}, quizChoiceName(categories, r.category)), h('td', {}, QUIZ_MODE_LABELS[r.mode].name), h('td', { class: 'text-end fw-bold' }, String(r.score)), h('td', {}, formatDate(r.date))),
        ),
      ),
    );
    append(
      recordsBox,
      tableWrap(table),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-outline-ink',
          onclick: async () => {
            if (!window.confirm('Effacer tous les résultats et records du quiz ? L\'historique de frappe n\'est pas touché.')) return;
            await repository().clearQuizResults();
            await loadRecords();
          },
        },
        'Effacer les résultats du quiz',
      ),
    );
  }

  // ----- game -----
  function startGame(daily?: { day: string; choice: string; questions: QuizQuestion[] }): void {
    const pool: QuizQuestion[] = daily ? daily.questions : quizPool(categories, choice);
    const gameMode: QuizModeId = daily ? 'classic' : mode;
    const questions = daily
      ? pickQuestions(pool, gameMode, pool.length, () => Math.random()).sort((a, b) => pool.findIndex((q) => q.id === a.id) - pool.findIndex((q) => q.id === b.id))
      : pickQuestions(pool, gameMode, count, () => Math.random());
    if (questions.length === 0) return;
    game = {
      id: newSessionId(),
      choice: daily ? daily.choice : choice,
      mode: gameMode,
      questions,
      sources: new Map(pool.map((q) => [q.id, q])),
      index: -1,
      score: 0,
      correct: 0,
      streak: 0,
      bestStreak: 0,
      jokers: new Set(JOKER_IDS),
      doubled: false,
      frozen: false,
      out: false,
      daily: daily?.day,
    };
    board?.destroy();
    board = createQuizBoard({ onAnswer: (a) => resolve(a), onTimeout: () => resolve(null), onJoker: useJoker });
    clear(play);
    append(
      play,
      h(
        'div',
        { class: 'quiz-play-head' },
        h('p', { class: 'mb-0 fw-semibold' }, `${quizChoiceName(categories, game.choice)} · ${QUIZ_MODE_LABELS[game.mode].name}${game.daily ? ' · Défi du jour' : ''}`),
        h('button', { type: 'button', class: 'btn btn-sm btn-outline-ink', onclick: () => abandon() }, 'Abandonner'),
      ),
      board.el,
    );
    setup.hidden = true;
    result.hidden = true;
    recordsBox.hidden = true;
    dailyBox.hidden = true;
    play.hidden = false;
    nextQuestion();
  }

  function statusText(g: Game): string {
    return `${g.score} points${g.streak >= 2 ? ` · série de ${g.streak}` : ''}`;
  }

  function nextQuestion(): void {
    const g = game;
    if (!g || !board || !alive) return;
    if (isGameOver(g.mode, g.index + 1, g.questions.length, 1, g.out ? 0 : 1)) {
      void finish();
      return;
    }
    g.index++;
    g.doubled = false;
    g.frozen = false;
    const q = g.questions[g.index];
    const cat = categoryOf(q.id);
    board.setStatus(statusText(g));
    board.setJokers(g.jokers);
    board.show({
      index: g.index,
      total: g.questions.length,
      question: q.question,
      code: q.code,
      codeLanguage: codeLanguageOf(cat?.id ?? ''),
      category: cat ? { name: cat.name, color: cat.color } : null,
      source: g.sources.get(q.id)?.source,
      kind: q.kind,
      options: q.kind === 'choice' ? q.options : [],
      limitMs: timeLimitMs(g.mode, false),
    });
  }

  function resolve(answer: QuizAnswer | null): void {
    const g = game;
    if (!g || !board) return;
    const q = g.questions[g.index];
    const turn = resolveTurn(q, g.mode, { answer, doubled: g.doubled, frozen: g.frozen, eliminated: false });
    g.score += turn.points;
    if (turn.correct) {
      g.correct++;
      g.streak++;
      g.bestStreak = Math.max(g.bestStreak, g.streak);
    } else {
      g.streak = 0;
    }
    if (turn.eliminatedNow) g.out = true;
    const message = turn.correct
      ? `Bonne réponse : +${turn.points} points${g.doubled ? ' (×2)' : ''}.`
      : `${answer ? 'Raté' : 'Temps écoulé'}.${turn.eliminatedNow ? ' Mort subite : la partie s\'arrête.' : ''}`;
    board.reveal({
      correct: turn.correct,
      points: turn.points,
      correctIndex: q.kind === 'choice' ? q.correct : null,
      display: q.kind === 'typed' ? q.display : null,
      picked: answer && 'choice' in answer ? answer.choice : null,
      typed: answer && 'text' in answer ? answer.text : null,
      message,
    });
    board.setStatus(statusText(g));
    const last = isGameOver(g.mode, g.index + 1, g.questions.length, 1, g.out ? 0 : 1);
    const skip = h('button', { type: 'button', class: 'btn btn-ink mt-2 quiz-next', onclick: () => goOn() }, last ? 'Voir le résultat' : 'Question suivante');
    board.el.append(skip);
    skip.focus();
    next = window.setTimeout(goOn, QUIZ_MODES[g.mode].revealMs + 1500);
    function goOn(): void {
      window.clearTimeout(next);
      skip.remove();
      nextQuestion();
    }
  }

  function useJoker(j: JokerId): void {
    const g = game;
    if (!g || !board || !g.jokers.has(j)) return;
    const q = g.questions[g.index];
    if (!jokerApplies(j, q)) return;
    g.jokers.delete(j);
    if (j === 'fifty' || (j === 'hint' && q.kind === 'choice')) board.removeOptions(jokerRemovals(q, j, () => Math.random()));
    else if (j === 'hint' && q.kind === 'typed') {
      const m = hintMask(q.display);
      board.showHint(m.mask, m.letters);
    } else if (j === 'x2') g.doubled = true;
    else if (j === 'freeze') {
      g.frozen = true;
      board.extend(FREEZE_BONUS_MS);
    }
    board.setJokers(g.jokers);
  }

  function abandon(): void {
    window.clearTimeout(next);
    board?.destroy();
    board = null;
    game = null;
    play.hidden = true;
    result.hidden = true;
    setup.hidden = false;
    recordsBox.hidden = false;
    renderSetup();
    void loadRecords();
  }

  async function finish(): Promise<void> {
    const g = game;
    if (!g) return;
    board?.destroy();
    board = null;
    const asked = g.index + 1;
    const res: QuizResult = {
      id: g.id,
      date: new Date().toISOString(),
      category: g.choice,
      mode: g.mode,
      questions: asked,
      correct: g.correct,
      score: g.score,
      bestStreak: g.bestStreak,
      ...(g.daily ? { daily: g.daily } : {}),
    };
    const previous = records.find((r) => r.category === res.category && r.mode === res.mode);
    const newRecord = res.score > 0 && (!previous || res.score > previous.score);
    const saved = await repository().saveQuizResult(res);
    if (!alive) return;
    await loadRecords();
    if (!alive) return;
    play.hidden = true;
    clear(result);
    append(
      result,
      h('h2', {}, g.out ? 'Éliminé !' : 'Partie terminée'),
      newRecord && saved ? h('p', { class: 'quiz-new-record' }, previous ? `Nouveau record ! L'ancien était de ${previous.score} points.` : 'Premier record pour cette catégorie et ce mode !') : null,
      h(
        'div',
        { class: 'readout quiz-readout' },
        h('div', { class: 'figure main' }, h('strong', {}, String(g.score)), h('span', {}, 'points')),
        h('div', { class: 'figure' }, h('strong', {}, `${g.correct}/${asked}`), h('span', {}, 'bonnes réponses')),
        h('div', { class: 'figure' }, h('strong', {}, String(g.bestStreak)), h('span', {}, 'meilleure série')),
      ),
      h('p', {}, `${quizChoiceName(categories, g.choice)} · ${QUIZ_MODE_LABELS[g.mode].name}`),
      saved ? null : h('p', { class: 'save-error' }, SAVE_FAILED_MESSAGE),
      h(
        'div',
        { class: 'd-flex flex-wrap gap-2' },
        h('button', { type: 'button', class: 'btn btn-ink', onclick: () => startGame() }, 'Rejouer'),
        h('button', { type: 'button', class: 'btn btn-outline-ink', onclick: () => abandon() }, 'Changer les réglages'),
      ),
    );
    result.hidden = false;
    game = null;
    (result.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  void repository()
    .listQuizCategories()
    .then((list) => {
      if (!alive) return;
      categories = list;
      renderSetup();
      void loadRecords();
    });

  return () => {
    alive = false;
    window.clearTimeout(next);
    board?.destroy();
  };
}
