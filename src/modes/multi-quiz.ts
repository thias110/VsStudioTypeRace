// Quiz game of a LAN room (#/multi): the server asks the questions, measures the answers and
// reveals them; this screen shows the question (quiz-board.ts), the scores of the room and the
// final standing, and saves the player's result with the solo quiz results (marked `multi`).
// Names come from other players: always rendered as text (h() children are text nodes).
import type { QuizCategory } from '../data/schema.ts';
import { quizCategoryOf } from '../engine/quiz.ts';
import type { JokerId } from '../engine/quiz.ts';
import { ordinal } from '../net/protocol.ts';
import type {
  ClientPayloads,
  ClientType,
  QuizConfig,
  QuizEndPayload,
  QuizJokerPayload,
  QuizPlayerView,
  QuizQuestionPayload,
  QuizRevealPayload,
  QuizTurnView,
} from '../net/protocol.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { QuizResult } from '../storage/repository.ts';
import { append, clear, h, tableWrap } from '../ui/dom.ts';
import { SAVE_FAILED_MESSAGE } from '../ui/labels.ts';
import { codeLanguageOf, createQuizBoard } from './quiz-board.ts';
import type { QuizBoard } from './quiz-board.ts';

export interface MultiQuizDeps {
  you(): string;
  send<K extends ClientType>(type: K, payload: ClientPayloads[K]): void;
  serverNow(): number;
  categories(): readonly QuizCategory[];
  /** Settings of the room (for the saved result). */
  config(): QuizConfig | null;
  isHost(): boolean;
  /** Arrived during the game: watches it. */
  isSpectator(): boolean;
  rematch(): void;
  leave(): void;
  say(text: string): void;
}

export interface MultiQuiz {
  el: HTMLElement;
  /** A game is shown (countdown, questions or results). */
  readonly gameId: string | null;
  start(p: { gameId: string; total: number; startAtServerMs: number }): void;
  question(p: QuizQuestionPayload): void;
  answered(p: { gameId: string; index: number; answered: string[] }): void;
  joker(p: QuizJokerPayload): void;
  reveal(p: QuizRevealPayload): void;
  end(p: QuizEndPayload): void;
  /** Back to the room (rematch, left the room). */
  reset(): void;
  destroy(): void;
}

/** "Victoire !", "2e sur 4"… for the player at the end of a quiz game. */
export function quizVerdict(rank: number | null, players: number, eliminated: boolean): string {
  if (rank === null) return 'Quiz terminé.';
  if (rank === 1) return players > 1 ? `Victoire ! Tu termines 1er sur ${players}.` : 'Quiz terminé : 1er.';
  return `Tu termines ${ordinal(rank)} sur ${players}${eliminated ? ' (éliminé en Mort subite)' : ''}.`;
}

/** Sentence under a revealed question for this player. */
export function turnMessage(turn: QuizTurnView | undefined, spectator: boolean): string {
  if (!turn || spectator) return 'Réponse révélée.';
  if (turn.correct) return `Bonne réponse : +${turn.points} points${turn.doubled ? ' (×2)' : ''}.`;
  return `${turn.answered ? 'Raté' : 'Temps écoulé'}.${turn.eliminatedNow ? ' Mort subite : tu es éliminé, tu regardes la suite.' : ''}`;
}

export function createMultiQuiz(deps: MultiQuizDeps): MultiQuiz {
  const heading = h('p', { class: 'quiz-multi-head fw-semibold mb-2', 'aria-live': 'off' });
  const boardBox = h('div', { class: 'quiz-multi-board' });
  const scores = h('ol', { class: 'quiz-scores list-unstyled mb-0', 'aria-label': 'Scores du salon' });
  const side = h('aside', { class: 'quiz-multi-side' }, h('h2', { class: 'h6' }, 'Scores'), scores);
  const results = h('section', { class: 'quiz-multi-results', hidden: true, 'aria-label': 'Résultats du quiz' });
  // The results take the place of the board at the end; the scores stay beside them.
  const el = h('section', { class: 'quiz-multi', hidden: true, 'aria-label': 'Quiz du salon' }, heading, h('div', { class: 'quiz-multi-grid' }, boardBox, side));

  let gameId: string | null = null;
  let total = 0;
  let startAt = 0;
  let countdown: number | undefined;
  let board: QuizBoard | null = null;
  let current: QuizQuestionPayload | null = null;
  let players: QuizPlayerView[] = [];
  let answeredIds = new Set<string>();
  let lastTurns = new Map<string, QuizTurnView>();
  let jokersLeft = new Set<JokerId>();
  let savedFor: string | null = null;
  let saveState: 'no' | 'ok' | 'failed' = 'no';

  function me(): QuizPlayerView | undefined {
    return players.find((p) => p.id === deps.you());
  }

  /** Plays this question: in the game, not eliminated, not a spectator. */
  function playing(): boolean {
    const m = me();
    return !deps.isSpectator() && m !== undefined && !m.eliminated && !m.left;
  }

  function ensureBoard(): QuizBoard {
    if (board) return board;
    board = createQuizBoard({
      onAnswer: (a) => {
        if (!current || !playing()) return;
        const base = { gameId: current.gameId, index: current.index };
        deps.send('quiz:answer', 'choice' in a ? { ...base, choice: a.choice } : { ...base, text: a.text });
        board?.lock('Réponse envoyée. On attend les autres joueurs…');
      },
      onJoker: (j) => {
        if (current && playing() && jokersLeft.has(j)) deps.send('quiz:joker', { gameId: current.gameId, index: current.index, joker: j });
      },
      onTimeout: () => board?.lock('Temps écoulé.'),
    });
    clear(boardBox);
    append(boardBox, board.el);
    return board;
  }

  function stopCountdown(): void {
    window.clearInterval(countdown);
    countdown = undefined;
  }

  function renderScores(): void {
    clear(scores);
    const list = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    for (const p of list) {
      const turn = lastTurns.get(p.id);
      const mark = current && answeredIds.has(p.id) ? 'a répondu' : turn ? (turn.correct ? `+${turn.points}` : turn.answered ? 'raté' : 'pas de réponse') : '';
      append(
        scores,
        h(
          'li',
          { class: `quiz-score${p.id === deps.you() ? ' you' : ''}${p.eliminated || p.left ? ' out' : ''}`, 'data-lane': String(p.lane) },
          h('span', { class: 'lane-chip', 'aria-hidden': 'true' }),
          h('span', { class: 'quiz-score-name' }, p.name, p.id === deps.you() ? ' (toi)' : ''),
          p.eliminated ? h('span', { class: 'badge' }, 'éliminé') : p.left ? h('span', { class: 'badge' }, 'parti') : null,
          h('span', { class: 'quiz-score-mark small' }, mark),
          h('strong', { class: 'quiz-score-points' }, String(p.score)),
        ),
      );
    }
  }

  function statusText(): string {
    const m = me();
    if (!m) return 'Tu regardes ce quiz.';
    return `${m.score} points${m.eliminated ? ' · éliminé' : ''}`;
  }

  function setHeading(text: string): void {
    heading.textContent = text;
    heading.hidden = text === '';
  }

  function show(): void {
    el.hidden = false;
  }

  return {
    el,
    get gameId() {
      return gameId;
    },

    start(p) {
      if (gameId === p.gameId) return;
      this.reset();
      gameId = p.gameId;
      total = p.total;
      startAt = p.startAtServerMs;
      show();
      const tick = () => {
        const left = Math.max(0, Math.ceil((startAt - deps.serverNow()) / 1000));
        setHeading(left > 0 ? `${total} questions · le quiz commence dans ${left} s` : `${total} questions · c'est parti !`);
        if (left <= 0) stopCountdown();
      };
      tick();
      countdown = window.setInterval(tick, 200);
      deps.say(`Le quiz commence dans ${Math.max(0, Math.ceil((startAt - deps.serverNow()) / 1000))} secondes.`);
    },

    question(p) {
      if (gameId !== p.gameId) {
        // Joined during the game: no countdown seen.
        this.reset();
        gameId = p.gameId;
        total = p.total;
        show();
      }
      stopCountdown();
      current = p;
      players = p.players;
      answeredIds = new Set(p.answered);
      lastTurns = new Map();
      const m = me();
      jokersLeft = new Set(m?.jokers ?? []);
      const b = ensureBoard();
      const cat = deps.categories().find((c) => c.id === quizCategoryOf(p.id));
      const source = cat?.questions.find((q) => q.id === p.id)?.source;
      // The board shows "Question n sur N" itself.
      setHeading('');
      b.setStatus(statusText());
      b.setJokers(playing() ? jokersLeft : null);
      b.show({
        index: p.index,
        total: p.total,
        question: p.question,
        code: p.code,
        codeLanguage: codeLanguageOf(cat?.id ?? ''),
        category: cat ? { name: cat.name, color: cat.color } : null,
        source,
        kind: p.kind,
        options: p.options,
        limitMs: Math.max(1, p.startedAt + p.limitMs - deps.serverNow()),
      });
      if (!playing()) b.lock(m?.eliminated ? 'Tu es éliminé : tu regardes la suite.' : 'Tu regardes ce quiz : tu joueras le prochain.');
      else if (answeredIds.has(deps.you())) b.lock('Réponse envoyée. On attend les autres joueurs…');
      renderScores();
      deps.say(`Question ${p.index + 1} sur ${p.total}.`);
    },

    answered(p) {
      if (p.gameId !== gameId || current?.index !== p.index) return;
      answeredIds = new Set(p.answered);
      renderScores();
    },

    joker(p) {
      if (p.gameId !== gameId || current?.index !== p.index || !board) return;
      jokersLeft.delete(p.joker);
      if (p.removed.length) board.removeOptions(p.removed);
      if (p.hint !== null) board.showHint(p.hint, p.letters);
      if (p.extraMs > 0) board.extend(p.extraMs);
      board.setJokers(jokersLeft);
      if (p.joker === 'x2') board.setStatus(`${statusText()} · points ×2 sur cette question`);
    },

    reveal(p) {
      if (p.gameId !== gameId) return;
      const b = ensureBoard();
      players = p.players;
      lastTurns = new Map(p.turns.map((t) => [t.id, t]));
      current = null;
      answeredIds = new Set();
      const mine = lastTurns.get(deps.you());
      const spectator = deps.isSpectator() || !mine;
      const message = turnMessage(mine, spectator);
      b.reveal({
        correct: !spectator && mine!.correct,
        points: mine?.points ?? 0,
        correctIndex: p.correctIndex,
        display: p.display,
        picked: mine?.choice ?? null,
        typed: mine?.text ?? null,
        message,
      });
      b.setStatus(statusText());
      setHeading(p.last ? 'Dernière question : le classement arrive.' : 'La question suivante arrive…');
      renderScores();
      deps.say(message);
    },

    end(p) {
      if (gameId !== null && p.gameId !== gameId) this.reset();
      gameId = p.gameId;
      stopCountdown();
      show();
      board?.destroy();
      board = null;
      clear(boardBox);
      current = null;
      players = p.standings;
      lastTurns = new Map();
      renderScores();
      const mine = p.standings.find((s) => s.id === deps.you());
      setHeading(`Quiz terminé · ${p.asked} question${p.asked > 1 ? 's' : ''}`);
      append(boardBox, results);
      const config = deps.config();
      const render = () => {
        clear(results);
        results.hidden = false;
        append(
          results,
          h('h2', {}, quizVerdict(mine?.rank ?? null, p.standings.length, mine?.eliminated ?? false)),
          tableWrap(
            h(
              'table',
              { class: 'table table-sm' },
              h('caption', { class: 'visually-hidden' }, 'Classement du quiz'),
              h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Place'), h('th', { scope: 'col' }, 'Joueur'), h('th', { scope: 'col', class: 'text-end' }, 'Points'), h('th', { scope: 'col', class: 'text-end' }, 'Bonnes réponses'), h('th', { scope: 'col', class: 'text-end' }, 'Meilleure série'))),
              h(
                'tbody',
                {},
                ...p.standings.map((s) =>
                  h(
                    'tr',
                    { class: s.id === deps.you() ? 'you' : '' },
                    h('td', {}, ordinal(s.rank)),
                    h('td', {}, s.name, s.id === deps.you() ? ' (toi)' : '', s.eliminated ? ' · éliminé' : s.left ? ' · parti' : ''),
                    h('td', { class: 'text-end fw-bold' }, String(s.score)),
                    h('td', { class: 'text-end' }, `${s.correct}/${p.asked}`),
                    h('td', { class: 'text-end' }, String(s.bestStreak)),
                  ),
                ),
              ),
            ),
          ),
          saveState === 'ok' ? h('p', { class: 'note' }, 'Ton résultat est dans tes résultats de quiz (les parties en salon ne comptent pas pour les records solo).') : saveState === 'failed' ? h('p', { class: 'save-error' }, SAVE_FAILED_MESSAGE) : null,
          h(
            'div',
            { class: 'd-flex flex-wrap gap-2' },
            deps.isHost() ? h('button', { type: 'button', class: 'btn btn-ink', onclick: () => deps.rematch() }, 'Revanche (retour au salon)') : h('p', { class: 'note mb-0' }, 'Le maître du salon peut proposer une revanche.'),
            h('button', { type: 'button', class: 'btn btn-outline-ink', onclick: () => deps.leave() }, 'Quitter le salon'),
          ),
        );
      };
      render();
      deps.say(`Quiz terminé. ${quizVerdict(mine?.rank ?? null, p.standings.length, mine?.eliminated ?? false)}`);
      if (mine && config && savedFor !== p.gameId) {
        savedFor = p.gameId;
        const res: QuizResult = {
          id: newSessionId(),
          date: new Date().toISOString(),
          category: config.category,
          mode: config.mode,
          questions: p.asked,
          correct: mine.correct,
          score: mine.score,
          bestStreak: mine.bestStreak,
          multi: { rank: mine.rank, players: p.standings.length },
        };
        void repository()
          .saveQuizResult(res)
          .then((ok) => {
            saveState = ok ? 'ok' : 'failed';
            if (gameId === p.gameId) render();
          });
      }
    },

    reset() {
      stopCountdown();
      board?.destroy();
      board = null;
      clear(boardBox);
      clear(results);
      results.hidden = true;
      clear(scores);
      setHeading('');
      el.hidden = true;
      gameId = null;
      current = null;
      players = [];
      answeredIds = new Set();
      lastTurns = new Map();
      saveState = 'no';
    },

    destroy() {
      stopCountdown();
      board?.destroy();
      board = null;
    },
  };
}
