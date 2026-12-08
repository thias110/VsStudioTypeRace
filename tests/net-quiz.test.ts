// Quiz games of the LAN rooms: the pure game (quiz-game.ts) and its place in the room (room.ts).
import { describe, expect, it } from 'vitest';
import { FREEZE_BONUS_MS, QUIZ_MODES, prepareQuestion } from '../src/engine/quiz.ts';
import type { PreparedQuestion, QuizModeId } from '../src/engine/quiz.ts';
import { COUNTDOWN_MS, DEFAULT_QUIZ_CONFIG, DEFAULT_RACE_CONFIG } from '../src/net/protocol.ts';
import { QuizGame, quizGameStandings } from '../src/net/quiz-game.ts';
import { Room } from '../src/net/room.ts';
import type { QuizBank } from '../src/net/room.ts';

/** Fisher-Yates with j = i at every step: the options keep their order, the right answer is option 0. */
const first = () => 0.999999;

function choice(n: number): PreparedQuestion {
  return prepareQuestion({ id: `quiz-php-${String(n).padStart(3, '0')}`, question: `Question ${n} ?`, answers: ['bon', 'faux 1', 'faux 2', 'faux 3'] }, first);
}

const typed = prepareQuestion({ id: 'quiz-git-001', question: 'Commande ?', typed: ['git stash', 'stash'] }, first);

function game(mode: QuizModeId = 'classic', questions: PreparedQuestion[] = [choice(1), choice(2), choice(3)], ids = ['a', 'b']): QuizGame {
  return new QuizGame({ gameId: 'quiz-1', mode, questions, players: ids.map((id, lane) => ({ id, name: id.toUpperCase(), lane })), startAt: 1000, random: first });
}

const all = () => true;

describe('QuizGame', () => {
  it('asks the first question at the end of the countdown, without its answer', () => {
    const g = game();
    expect(g.tick(999, all)).toEqual([]);
    expect(g.answer('a', 'quiz-1', 0, { choice: 0 }, 999)).toEqual({ ok: false, code: 'too_early' });
    expect(g.tick(1000, all)).toEqual(['question']);
    const q = g.questionView()!;
    expect(q).toMatchObject({ index: 0, total: 3, kind: 'choice', options: ['bon', 'faux 1', 'faux 2', 'faux 3'], startedAt: 1000, limitMs: 15_000, answered: [] });
    for (const secret of ['correct', 'correctIndex', 'accepted', 'display']) expect(Object.keys(q)).not.toContain(secret);
  });

  it('measures the time on the server, reveals when everyone answered, scores like the solo quiz', () => {
    const g = game();
    g.tick(1000, all);
    expect(g.answer('a', 'quiz-1', 0, { choice: 0 }, 1000)).toEqual({ ok: true });
    expect(g.answer('a', 'quiz-1', 0, { choice: 1 }, 1100)).toEqual({ ok: false, code: 'too_late' });
    expect(g.tick(2000, all)).toEqual([]); // b has not answered yet
    expect(g.answered()).toEqual(['a']);
    g.answer('b', 'quiz-1', 0, { choice: 2 }, 8500);
    expect(g.tick(8500, all)).toEqual(['reveal']);
    const r = g.revealView()!;
    expect(r.correctIndex).toBe(0);
    expect(r.turns.find((t) => t.id === 'a')).toMatchObject({ correct: true, points: 1000, choice: 0 });
    expect(r.turns.find((t) => t.id === 'b')).toMatchObject({ correct: false, points: 0, choice: 2 });
    expect(r.nextAt).toBe(8500 + QUIZ_MODES.classic.revealMs);
    expect(g.tick(r.nextAt - 1, all)).toEqual([]);
    expect(g.tick(r.nextAt, all)).toEqual(['question']);
    expect(g.questionView()!.index).toBe(1);
  });

  it('does not wait for a dropped player nor past the time limit', () => {
    const g = game();
    g.tick(1000, all);
    g.answer('a', 'quiz-1', 0, { choice: 0 }, 1500);
    expect(g.tick(1600, (id) => id !== 'b')).toEqual(['reveal']);

    const h = game();
    h.tick(1000, all);
    expect(h.tick(1000 + 15_000, all)).toEqual([]);
    expect(h.answer('a', 'quiz-1', 0, { choice: 0 }, 1000 + 15_001)).toEqual({ ok: false, code: 'too_late' });
    expect(h.tick(1000 + 15_001, all)).toEqual(['reveal']);
  });

  it('applies the jokers for one player only, once per game', () => {
    const g = game();
    g.tick(1000, all);
    const fifty = g.joker('a', 'quiz-1', 0, 'fifty', 1000);
    expect(fifty.ok && fifty.effect.removed).toHaveLength(2);
    expect(fifty.ok && fifty.effect.removed).not.toContain(0);
    expect(g.joker('a', 'quiz-1', 0, 'fifty', 1000)).toEqual({ ok: false, code: 'joker_used' });
    const freeze = g.joker('a', 'quiz-1', 0, 'freeze', 1000);
    expect(freeze.ok && freeze.effect.extraMs).toBe(FREEZE_BONUS_MS);
    g.joker('a', 'quiz-1', 0, 'x2', 1000);
    expect(g.effectsOf('a').map((e) => e.joker)).toEqual(['fifty', 'freeze', 'x2']);
    expect(g.effectsOf('b')).toEqual([]);
    // +5 s: a can still answer after the normal limit; b cannot.
    expect(g.answer('b', 'quiz-1', 0, { choice: 0 }, 1000 + 15_500)).toEqual({ ok: false, code: 'too_late' });
    expect(g.answer('a', 'quiz-1', 0, { choice: 0 }, 1000 + 15_500)).toEqual({ ok: true });
    g.tick(1000 + 15_500, all);
    const turn = g.revealView()!.turns.find((t) => t.id === 'a')!;
    expect(turn).toMatchObject({ correct: true, doubled: true });
    expect(turn.points).toBeGreaterThan(1000);
    expect(g.playerViews().find((p) => p.id === 'a')!.jokers).toEqual(['hint']);
    expect(g.playerViews().find((p) => p.id === 'b')!.jokers).toEqual(['fifty', 'hint', 'x2', 'freeze']);
  });

  it('takes typed answers and gives the first letter as a hint', () => {
    const g = game('classic', [typed]);
    g.tick(1000, all);
    expect(g.joker('a', 'quiz-1', 0, 'fifty', 1000)).toEqual({ ok: false, code: 'joker_used' });
    const hint = g.joker('a', 'quiz-1', 0, 'hint', 1000);
    expect(hint.ok && hint.effect).toMatchObject({ hint: 'G•• •••••', letters: 8 });
    g.answer('a', 'quiz-1', 0, { text: 'Git Stash' }, 2000);
    g.answer('b', 'quiz-1', 0, { text: 'git pop' }, 2000);
    g.tick(2000, all);
    const r = g.revealView()!;
    expect(r).toMatchObject({ correctIndex: null, display: 'git stash', last: true });
    expect(r.turns.map((t) => t.correct)).toEqual([true, false]);
  });

  it('eliminates on a wrong answer in Mort subite and stops with one survivor', () => {
    const g = game('sudden');
    g.tick(1000, all);
    g.answer('a', 'quiz-1', 0, { choice: 0 }, 1200);
    g.answer('b', 'quiz-1', 0, { choice: 1 }, 1200);
    expect(g.tick(1200, all)).toEqual(['reveal']);
    expect(g.revealView()!).toMatchObject({ last: true });
    expect(g.revealView()!.turns.find((t) => t.id === 'b')!.eliminatedNow).toBe(true);
    expect(g.answer('b', 'quiz-1', 1, { choice: 0 }, 1300)).toEqual({ ok: false, code: 'too_late' });
    expect(g.tick(1200 + QUIZ_MODES.sudden.revealMs, all)).toEqual(['over']);
    const end = g.endView()!;
    expect(end.asked).toBe(1);
    expect(end.standings.map((s) => [s.id, s.rank, s.eliminated])).toEqual([['a', 1, false], ['b', 2, true]]);
  });

  it('ends after the last question and ranks by score (equal scores share a rank)', () => {
    const g = game('classic', [choice(1)], ['a', 'b', 'c']);
    g.tick(1000, all);
    g.answer('a', 'quiz-1', 0, { choice: 0 }, 1000);
    g.answer('b', 'quiz-1', 0, { choice: 0 }, 1000);
    g.answer('c', 'quiz-1', 0, { choice: 3 }, 1000);
    g.tick(1000, all);
    g.tick(1000 + QUIZ_MODES.classic.revealMs, all);
    expect(g.phase).toBe('over');
    expect(g.endView()!.standings.map((s) => [s.id, s.rank, s.score])).toEqual([['a', 1, 1000], ['b', 1, 1000], ['c', 3, 0]]);
  });

  it('keeps a player who left in the standing but stops waiting for them', () => {
    const g = game();
    g.tick(1000, all);
    g.leave('b');
    expect(g.answer('b', 'quiz-1', 0, { choice: 0 }, 1100)).toEqual({ ok: false, code: 'not_playing' });
    g.answer('a', 'quiz-1', 0, { choice: 0 }, 1100);
    expect(g.tick(1100, all)).toEqual(['reveal']);
    expect(g.playerViews().find((p) => p.id === 'b')!.left).toBe(true);
  });

  it('refuses another game or another question', () => {
    const g = game();
    g.tick(1000, all);
    expect(g.answer('a', 'quiz-2', 0, { choice: 0 }, 1100)).toEqual({ ok: false, code: 'not_playing' });
    expect(g.answer('a', 'quiz-1', 1, { choice: 0 }, 1100)).toEqual({ ok: false, code: 'too_late' });
    expect(g.answer('z', 'quiz-1', 0, { choice: 0 }, 1100)).toEqual({ ok: false, code: 'not_playing' });
  });
});

describe('quizGameStandings', () => {
  it('puts the survivors of Mort subite first, whatever their score', () => {
    const players = [
      { name: 'A', score: 3000, eliminatedAt: 2 },
      { name: 'B', score: 900, eliminatedAt: null },
      { name: 'C', score: 2000, eliminatedAt: 2 },
    ];
    expect(quizGameStandings(players, true).map((p) => [p.name, p.rank])).toEqual([['B', 1], ['A', 2], ['C', 3]]);
    expect(quizGameStandings(players, false).map((p) => [p.name, p.rank])).toEqual([['A', 1], ['C', 2], ['B', 3]]);
  });
});

describe('Room with a quiz', () => {
  const bank: QuizBank[] = [{ id: 'php', group: 'langage', questions: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `quiz-php-00${n}`, question: `Q${n} ?`, answers: ['bon', 'faux'] })) }];
  let n = 0;
  const deps = { items: [], quiz: bank, random: first, newId: (p: string) => `${p}-${++n}` };

  function readyRoom(config = { ...DEFAULT_QUIZ_CONFIG, category: 'php', count: 5 }): Room {
    const room = new Room('r1', 'Salle', config, deps);
    room.join('a', 'Alice');
    room.join('b', 'Bob');
    room.setReady('a', true);
    room.setReady('b', true);
    return room;
  }

  it('starts a game with the room settings, plays it and goes to the results', () => {
    const room = readyRoom();
    expect(room.start('a', 0)).toEqual({ ok: true });
    expect(room.phase).toBe('countdown');
    const game = room.quiz!;
    expect(game.total).toBe(5);
    expect(room.view()).toMatchObject({ raceId: game.gameId, itemId: null, startAt: COUNTDOWN_MS });
    expect(room.raceState(0)).toBeNull();
    expect(room.quizAnswer('a', game.gameId, 0, { choice: 0 }, 10)).toEqual({ ok: false, code: 'too_early' });
    expect(room.tick(COUNTDOWN_MS)).toEqual([{ type: 'racing' }, { type: 'question' }]);
    let t = COUNTDOWN_MS;
    for (let i = 0; i < 5; i++) {
      expect(room.quizAnswer('a', game.gameId, i, { choice: 0 }, t + 100)).toEqual({ ok: true });
      expect(room.quizAnswer('b', game.gameId, i, { choice: 1 }, t + 100)).toEqual({ ok: true });
      expect(room.tick(t + 100)).toEqual([{ type: 'reveal' }]);
      t = game.nextAt;
      expect(room.tick(t)).toEqual(i < 4 ? [{ type: 'question' }] : [{ type: 'results' }]);
    }
    expect(room.phase).toBe('results');
    expect(game.endView()!.standings[0]).toMatchObject({ id: 'a', rank: 1, correct: 5 });
    expect(room.rematch('a')).toEqual({ ok: true });
    expect(room.phase).toBe('lobby');
  });

  it('refuses a quiz without questions, and spectators cannot answer', () => {
    const empty = readyRoom({ ...DEFAULT_QUIZ_CONFIG, category: 'sql', count: 5 });
    expect(empty.start('a', 0)).toEqual({ ok: false, code: 'no_item' });
    const room = readyRoom();
    room.start('a', 0);
    room.join('c', 'Chloé');
    expect(room.view().players.find((p) => p.id === 'c')!.spectator).toBe(true);
    room.tick(COUNTDOWN_MS);
    expect(room.quizAnswer('c', room.quiz!.gameId, 0, { choice: 0 }, COUNTDOWN_MS)).toEqual({ ok: false, code: 'not_playing' });
  });

  it('switches back to a race: the quiz is forgotten', () => {
    const room = readyRoom();
    room.start('a', 0);
    room.leave('b');
    room.tick(COUNTDOWN_MS);
    expect(room.quiz!.playerViews().find((p) => p.id === 'b')!.left).toBe(true);
    const other = new Room('r2', 'Salle', DEFAULT_RACE_CONFIG, { ...deps, items: [{ id: 'php-a', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: 10 }] });
    other.join('a', 'Alice');
    other.join('b', 'Bob');
    other.configure('a', { ...DEFAULT_QUIZ_CONFIG, category: 'php' });
    other.configure('a', DEFAULT_RACE_CONFIG);
    other.setReady('a', true);
    other.setReady('b', true);
    expect(other.start('a', 0)).toEqual({ ok: true });
    expect(other.quiz).toBeNull();
    expect(other.view().itemId).toBe('php-a');
  });
});
