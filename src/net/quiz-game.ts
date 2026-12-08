// One quiz game in a LAN room, decided by the server: questions, the time of each one, the
// answers, the jokers, the points, the reveal and the end. Pure: no network, no timers. The room
// (room.ts) feeds it the answers and the time (`now`, server milliseconds) and calls `tick`.
// The rules are those of the solo quiz (src/engine/quiz.ts); here the server measures the time
// of every answer and keeps the right answer to itself until the reveal.
// Run directly by Node (server/), so only erasable TypeScript syntax here.
import {
  FREEZE_BONUS_MS,
  JOKER_IDS,
  QUIZ_MODES,
  hintMask,
  isGameOver,
  jokerApplies,
  jokerRemovals,
  resolveTurn,
  timeLimitMs,
} from '../engine/quiz.ts';
import type { JokerId, PreparedQuestion, QuizAnswer, QuizModeId } from '../engine/quiz.ts';
import type { ErrorCode, QuizEndPayload, QuizJokerPayload, QuizPlayerView, QuizQuestionPayload, QuizRevealPayload, QuizTurnView } from './protocol.ts';

type Fail = { ok: false; code: ErrorCode };

interface Player {
  id: string;
  name: string;
  lane: number;
  score: number;
  correct: number;
  streak: number;
  bestStreak: number;
  /** Question index at which the player was eliminated (Mort subite). */
  eliminatedAt: number | null;
  left: boolean;
  jokers: Set<JokerId>;
}

interface Turn {
  answer: QuizAnswer | null;
  doubled: boolean;
  frozen: boolean;
  /** Joker effects, sent again to a player who comes back during the question. */
  effects: QuizJokerPayload[];
}

export type QuizGamePhase = 'countdown' | 'question' | 'reveal' | 'over';

export type QuizGameEvent = 'question' | 'reveal' | 'over';

/** "I answer" as the room receives it (the time is the server's, never the client's). */
export type QuizAnswerInput = { choice: number } | { text: string };

export interface QuizGameOptions {
  gameId: string;
  mode: QuizModeId;
  questions: readonly PreparedQuestion[];
  players: readonly { id: string; name: string; lane: number }[];
  /** Server time of the first question (end of the countdown). */
  startAt: number;
  random: () => number;
}

/**
 * Standing at the end: best score first. In Mort subite the players who stayed in longer come
 * first whatever their score. Equal players share a rank (1, 1, 3), then by name.
 */
export function quizGameStandings<T extends { name: string; score: number; eliminatedAt: number | null }>(players: readonly T[], suddenDeath: boolean): (T & { rank: number })[] {
  const survived = (p: T) => (suddenDeath ? (p.eliminatedAt ?? Infinity) : 0);
  const better = (a: T, b: T) => survived(a) > survived(b) || (survived(a) === survived(b) && a.score > b.score);
  const list = [...players].sort((a, b) => survived(b) - survived(a) || b.score - a.score || a.name.localeCompare(b.name));
  return list.map((p) => ({ ...p, rank: 1 + list.filter((o) => better(o, p)).length }));
}

export class QuizGame {
  readonly gameId: string;
  readonly mode: QuizModeId;
  readonly startAt: number;
  phase: QuizGamePhase = 'countdown';
  /** Current question (-1 before the first one). */
  index = -1;
  /** Server time the current question appeared. */
  questionAt = 0;
  /** End of the current reveal. */
  nextAt = 0;
  private readonly questions: readonly PreparedQuestion[];
  private readonly players: Player[];
  private readonly random: () => number;
  private turns = new Map<string, Turn>();
  private lastReveal: QuizRevealPayload | null = null;

  constructor(opts: QuizGameOptions) {
    this.gameId = opts.gameId;
    this.mode = opts.mode;
    this.questions = opts.questions;
    this.startAt = opts.startAt;
    this.random = opts.random;
    this.players = opts.players.map((p) => ({ ...p, score: 0, correct: 0, streak: 0, bestStreak: 0, eliminatedAt: null, left: false, jokers: new Set(JOKER_IDS) }));
  }

  get total(): number {
    return this.questions.length;
  }

  /** Questions asked so far (the current one included). */
  get asked(): number {
    return this.index + 1;
  }

  isPlayer(playerId: string): boolean {
    return this.players.some((p) => p.id === playerId);
  }

  private player(playerId: string): Player | undefined {
    return this.players.find((p) => p.id === playerId);
  }

  /** Still answering: in the game, not eliminated, not gone. */
  private inPlay(p: Player): boolean {
    return p.eliminatedAt === null && !p.left;
  }

  private turn(playerId: string): Turn {
    let t = this.turns.get(playerId);
    if (!t) {
      t = { answer: null, doubled: false, frozen: false, effects: [] };
      this.turns.set(playerId, t);
    }
    return t;
  }

  /** Time this player has for the current question (+5 s with the joker). */
  private limitOf(playerId: string): number {
    return timeLimitMs(this.mode, this.turns.get(playerId)?.frozen ?? false);
  }

  /** The player left the room: no longer waited for, kept in the standing. */
  leave(playerId: string): void {
    const p = this.player(playerId);
    if (p) p.left = true;
  }

  private check(playerId: string, gameId: string, index: number, now: number): { ok: true; player: Player } | Fail {
    const p = this.player(playerId);
    if (gameId !== this.gameId || !p || p.left) return { ok: false, code: 'not_playing' };
    if (this.phase === 'countdown') return { ok: false, code: 'too_early' };
    if (this.phase !== 'question' || index !== this.index) return { ok: false, code: 'too_late' };
    if (p.eliminatedAt !== null) return { ok: false, code: 'not_playing' };
    if (now > this.questionAt + this.limitOf(playerId)) return { ok: false, code: 'too_late' };
    return { ok: true, player: p };
  }

  /** One answer per question; the time taken is measured here. */
  answer(playerId: string, gameId: string, index: number, input: QuizAnswerInput, now: number): { ok: true } | Fail {
    const c = this.check(playerId, gameId, index, now);
    if (!c.ok) return c;
    const t = this.turn(playerId);
    if (t.answer) return { ok: false, code: 'too_late' };
    const ms = Math.max(0, now - this.questionAt);
    t.answer = 'choice' in input ? { choice: input.choice, ms } : { text: input.text, ms };
    return { ok: true };
  }

  /** A joker, once per game; its effect goes to this player only. */
  joker(playerId: string, gameId: string, index: number, joker: JokerId, now: number): { ok: true; effect: QuizJokerPayload } | Fail {
    const c = this.check(playerId, gameId, index, now);
    if (!c.ok) return c;
    const q = this.questions[this.index];
    const t = this.turn(playerId);
    if (!c.player.jokers.has(joker) || !jokerApplies(joker, q) || t.answer) return { ok: false, code: 'joker_used' };
    c.player.jokers.delete(joker);
    const effect: QuizJokerPayload = { gameId: this.gameId, index: this.index, joker, removed: [], hint: null, letters: 0, extraMs: 0 };
    if (joker === 'fifty' || (joker === 'hint' && q.kind === 'choice')) effect.removed = jokerRemovals(q, joker, this.random);
    else if (joker === 'hint' && q.kind === 'typed') {
      const m = hintMask(q.display);
      effect.hint = m.mask;
      effect.letters = m.letters;
    } else if (joker === 'x2') t.doubled = true;
    else if (joker === 'freeze') {
      t.frozen = true;
      effect.extraMs = FREEZE_BONUS_MS;
    }
    t.effects.push(effect);
    return { ok: true, effect };
  }

  /** Who has answered the current question. */
  answered(): string[] {
    return [...this.turns.entries()].filter(([, t]) => t.answer !== null).map(([id]) => id);
  }

  /**
   * Advances the clock: first question at the end of the countdown, reveal when every player
   * still waited for has answered (or their time is up), next question after the reveal.
   * `connected` says who is waited for: a dropped player never holds the game up.
   */
  tick(now: number, connected: (playerId: string) => boolean): QuizGameEvent[] {
    const events: QuizGameEvent[] = [];
    if (this.phase === 'countdown') {
      if (now < this.startAt) return events;
      // One step per tick: the question is sent before anything can reveal it.
      this.ask(this.startAt);
      return ['question'];
    }
    if (this.phase === 'question') {
      const waiting = this.players.filter((p) => this.inPlay(p) && connected(p.id) && !this.turns.get(p.id)?.answer && now <= this.questionAt + this.limitOf(p.id));
      const timeUp = this.players.every((p) => !this.inPlay(p) || now > this.questionAt + this.limitOf(p.id));
      if (waiting.length === 0 || timeUp) {
        this.reveal(now);
        events.push('reveal');
      }
    }
    if (this.phase === 'reveal' && now >= this.nextAt) {
      if (this.over()) {
        this.phase = 'over';
        events.push('over');
      } else {
        this.ask(now);
        events.push('question');
      }
    }
    return events;
  }

  private over(): boolean {
    const alive = this.players.filter((p) => this.inPlay(p)).length;
    // Everybody left: nothing more to ask.
    if (this.players.every((p) => p.left)) return true;
    return isGameOver(this.mode, this.asked, this.total, this.players.length, alive);
  }

  private ask(at: number): void {
    this.index++;
    this.questionAt = at;
    this.turns = new Map();
    this.phase = 'question';
  }

  private reveal(now: number): void {
    const q = this.questions[this.index];
    const turns: QuizTurnView[] = [];
    for (const p of this.players) {
      const t = this.turns.get(p.id) ?? { answer: null, doubled: false, frozen: false, effects: [] };
      const r = resolveTurn(q, this.mode, { answer: t.answer, doubled: t.doubled, frozen: t.frozen, eliminated: p.eliminatedAt !== null || p.left });
      if (p.eliminatedAt === null && !p.left) {
        p.score += r.points;
        if (r.correct) {
          p.correct++;
          p.streak++;
          p.bestStreak = Math.max(p.bestStreak, p.streak);
        } else p.streak = 0;
        if (r.eliminatedNow) p.eliminatedAt = this.index;
      }
      turns.push({
        id: p.id,
        answered: t.answer !== null,
        correct: r.correct,
        points: r.points,
        choice: t.answer && 'choice' in t.answer ? t.answer.choice : null,
        text: t.answer && 'text' in t.answer ? t.answer.text : null,
        doubled: t.doubled,
        eliminatedNow: r.eliminatedNow && !p.left,
      });
    }
    this.phase = 'reveal';
    this.nextAt = now + QUIZ_MODES[this.mode].revealMs;
    this.lastReveal = {
      gameId: this.gameId,
      index: this.index,
      total: this.total,
      correctIndex: q.kind === 'choice' ? q.correct : null,
      display: q.kind === 'typed' ? q.display : null,
      turns,
      players: this.playerViews(),
      nextAt: this.nextAt,
      last: this.over(),
    };
  }

  playerViews(): QuizPlayerView[] {
    return this.players.map((p) => ({
      id: p.id,
      name: p.name,
      lane: p.lane,
      score: p.score,
      correct: p.correct,
      bestStreak: p.bestStreak,
      eliminated: p.eliminatedAt !== null,
      left: p.left,
      jokers: JOKER_IDS.filter((j) => p.jokers.has(j)),
    }));
  }

  /** The current question, without its answer (null outside a question). */
  questionView(): QuizQuestionPayload | null {
    if (this.phase !== 'question') return null;
    const q = this.questions[this.index];
    return {
      gameId: this.gameId,
      index: this.index,
      total: this.total,
      id: q.id,
      question: q.question,
      code: q.code,
      kind: q.kind,
      options: q.kind === 'choice' ? [...q.options] : [],
      startedAt: this.questionAt,
      limitMs: timeLimitMs(this.mode, false),
      players: this.playerViews(),
      answered: this.answered(),
    };
  }

  /** Jokers this player used on the current question (to show them again after a reconnection). */
  effectsOf(playerId: string): QuizJokerPayload[] {
    return this.phase === 'question' ? [...(this.turns.get(playerId)?.effects ?? [])] : [];
  }

  /** The last reveal (during the reveal phase only). */
  revealView(): QuizRevealPayload | null {
    return this.phase === 'reveal' ? this.lastReveal : null;
  }

  endView(): QuizEndPayload | null {
    if (this.phase !== 'over') return null;
    const views = this.playerViews();
    const ranked = quizGameStandings(
      this.players.map((p) => ({ name: p.name, score: p.score, eliminatedAt: p.eliminatedAt, view: views.find((v) => v.id === p.id)! })),
      QUIZ_MODES[this.mode].suddenDeath,
    );
    return { gameId: this.gameId, asked: this.asked, standings: ranked.map((r) => ({ ...r.view, rank: r.rank })) };
  }
}
