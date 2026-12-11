import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/daily.ts';
import {
  FREEZE_BONUS_MS,
  QUIZ_MODES,
  hintMask,
  isCorrect,
  isGameOver,
  isJokerId,
  isQuizModeId,
  jokerApplies,
  jokerRemovals,
  normalizeAnswer,
  QUIZ_MIX_ALL,
  QUIZ_MIX_CFPT,
  pickQuestions,
  quizCategoryOf,
  quizPool,
  quizRecords,
  prepareQuestion,
  questionCount,
  quizStandings,
  resolveTurn,
  scoreAnswer,
  shuffle,
  timeLimitMs,
} from '../src/engine/quiz.ts';
import type { PreparedQuestion, QuizSourceQuestion } from '../src/engine/quiz.ts';

const choice: QuizSourceQuestion = { id: 'php-1', question: 'Concaténer ?', answers: ['.', '+', '&', '..'] };
const typed: QuizSourceQuestion = { id: 'git-1', question: 'Commande ?', typed: ['Git Status', 'status'] };

describe('modes', () => {
  it('keeps the CodeDuel timings', () => {
    expect(QUIZ_MODES.classic.questionMs).toBe(15_000);
    expect(QUIZ_MODES.blitz.questionMs).toBe(7000);
    expect(QUIZ_MODES.blitz.speed).toBe(1.6);
    expect(QUIZ_MODES.sudden.suddenDeath).toBe(true);
    expect(QUIZ_MODES.marathon.questionMs).toBe(25_000);
  });

  it('recognises ids', () => {
    expect(isQuizModeId('blitz')).toBe(true);
    expect(isQuizModeId('turbo')).toBe(false);
    expect(isJokerId('x2')).toBe(true);
    expect(isJokerId(3)).toBe(false);
  });

  it('doubles the count in Marathon, capped by the bank', () => {
    expect(questionCount('classic', 10, 40)).toBe(10);
    expect(questionCount('marathon', 10, 40)).toBe(20);
    expect(questionCount('marathon', 10, 12)).toBe(12);
    expect(questionCount('classic', 10, 0)).toBe(0);
  });
});

describe('questions', () => {
  it('shuffles a copy and keeps every item', () => {
    const src = [1, 2, 3, 4, 5];
    const out = shuffle(src, mulberry32(1));
    expect(src).toEqual([1, 2, 3, 4, 5]);
    expect([...out].sort()).toEqual(src);
  });

  it('shuffles the options and remembers where the right one went', () => {
    for (let seed = 0; seed < 20; seed++) {
      const q = prepareQuestion(choice, mulberry32(seed));
      expect(q.kind).toBe('choice');
      if (q.kind !== 'choice') return;
      expect([...q.options].sort()).toEqual([...choice.answers!].sort());
      expect(q.options[q.correct]).toBe('.');
    }
  });

  it('prepares a typed question with normalised variants', () => {
    const q = prepareQuestion(typed, mulberry32(1));
    expect(q).toMatchObject({ kind: 'typed', display: 'Git Status', accepted: ['gitstatus', 'status'] });
  });

  it('draws distinct questions', () => {
    const pool = Array.from({ length: 30 }, (_, i) => ({ ...choice, id: `q-${i}` }));
    const qs = pickQuestions(pool, 'classic', 10, mulberry32(7));
    expect(qs).toHaveLength(10);
    expect(new Set(qs.map((q) => q.id)).size).toBe(10);
  });
});

describe('answers', () => {
  it('normalises case, accents, spaces and punctuation', () => {
    expect(normalizeAnswer('  Élément, d\'É-tat !')).toBe('elementdetat');
    expect(normalizeAnswer('git status')).toBe(normalizeAnswer('GIT-STATUS'));
  });

  it('checks choices and typed answers', () => {
    const c = prepareQuestion(choice, mulberry32(3)) as Extract<PreparedQuestion, { kind: 'choice' }>;
    expect(isCorrect(c, { choice: c.correct, ms: 0 })).toBe(true);
    expect(isCorrect(c, { choice: (c.correct + 1) % 4, ms: 0 })).toBe(false);
    expect(isCorrect(c, { text: '.', ms: 0 })).toBe(false);
    expect(isCorrect(c, null)).toBe(false);
    const t = prepareQuestion(typed, mulberry32(3));
    expect(isCorrect(t, { text: 'GIT status', ms: 0 })).toBe(true);
    expect(isCorrect(t, { text: 'Status!', ms: 0 })).toBe(true);
    expect(isCorrect(t, { text: 'log', ms: 0 })).toBe(false);
    expect(isCorrect(t, { choice: 0, ms: 0 })).toBe(false);
  });
});

describe('points', () => {
  it('gives 500 + a speed bonus', () => {
    expect(scoreAnswer('classic', true, 0, false, false)).toBe(1000);
    expect(scoreAnswer('classic', true, 7500, false, false)).toBe(750);
    expect(scoreAnswer('classic', true, 15_000, false, false)).toBe(500);
    expect(scoreAnswer('classic', true, 99_000, false, false)).toBe(500);
    expect(scoreAnswer('classic', true, -5, false, false)).toBe(1000);
    expect(scoreAnswer('blitz', true, 0, false, false)).toBe(1300);
    expect(scoreAnswer('classic', false, 0, false, false)).toBe(0);
  });

  it('doubles with ×2 and measures against the longer time with +5 s', () => {
    expect(scoreAnswer('classic', true, 0, false, true)).toBe(2000);
    expect(timeLimitMs('classic', true)).toBe(15_000 + FREEZE_BONUS_MS);
    expect(scoreAnswer('classic', true, 10_000, true, false)).toBe(750);
  });

  it('eliminates on a miss in Mort subite only', () => {
    const q = prepareQuestion(choice, mulberry32(3)) as Extract<PreparedQuestion, { kind: 'choice' }>;
    const miss = { answer: null, doubled: false, frozen: false, eliminated: false };
    expect(resolveTurn(q, 'sudden', miss)).toEqual({ correct: false, points: 0, eliminatedNow: true });
    expect(resolveTurn(q, 'classic', miss).eliminatedNow).toBe(false);
    expect(resolveTurn(q, 'sudden', { ...miss, eliminated: true, answer: { choice: q.correct, ms: 0 } })).toEqual({ correct: false, points: 0, eliminatedNow: false });
    expect(resolveTurn(q, 'sudden', { ...miss, answer: { choice: q.correct, ms: 0 } })).toEqual({ correct: true, points: 1000, eliminatedNow: false });
  });

  it('ends Mort subite with one survivor', () => {
    expect(isGameOver('sudden', 3, 10, 3, 1)).toBe(true);
    expect(isGameOver('sudden', 3, 10, 3, 2)).toBe(false);
    expect(isGameOver('sudden', 3, 10, 1, 1)).toBe(false);
    expect(isGameOver('sudden', 3, 10, 1, 0)).toBe(true);
    expect(isGameOver('classic', 3, 10, 3, 0)).toBe(false);
    expect(isGameOver('classic', 10, 10, 3, 3)).toBe(true);
  });
});

describe('jokers', () => {
  it('removes 2 or 1 wrong options, never the right one', () => {
    for (let seed = 0; seed < 20; seed++) {
      const q = prepareQuestion(choice, mulberry32(seed)) as Extract<PreparedQuestion, { kind: 'choice' }>;
      const fifty = jokerRemovals(q, 'fifty', mulberry32(seed + 100));
      expect(fifty).toHaveLength(2);
      expect(fifty).not.toContain(q.correct);
      expect(jokerRemovals(q, 'hint', mulberry32(seed))).toHaveLength(1);
    }
    expect(jokerRemovals(prepareQuestion(typed, mulberry32(1)), 'fifty', mulberry32(1))).toEqual([]);
  });

  it('masks a typed answer', () => {
    expect(hintMask('git status')).toEqual({ mask: 'G•• ••••••', letters: 9 });
  });

  it('knows which joker applies', () => {
    expect(jokerApplies('fifty', { kind: 'typed' })).toBe(false);
    expect(jokerApplies('hint', { kind: 'typed' })).toBe(true);
    expect(jokerApplies('fifty', { kind: 'choice' })).toBe(true);
  });
});

describe('standings', () => {
  it('shares ranks on equal scores', () => {
    const r = quizStandings([
      { id: 'a', name: 'Zoé', score: 500 },
      { id: 'b', name: 'Ali', score: 900 },
      { id: 'c', name: 'Bea', score: 500 },
    ]);
    expect(r.map((p) => [p.id, p.rank])).toEqual([['b', 1], ['c', 2], ['a', 2]]);
  });
});

describe('pools', () => {
  const cats = [
    { id: 'php', group: 'langage', questions: ['p1', 'p2'] },
    { id: 'm114', group: 'cfpt', questions: ['m1'] },
    { id: 'm426', group: 'cfpt', questions: ['n1', 'n2'] },
  ];
  it('picks a category or a mix', () => {
    expect(quizPool(cats, 'php')).toEqual(['p1', 'p2']);
    expect(quizPool(cats, QUIZ_MIX_ALL)).toHaveLength(5);
    expect(quizPool(cats, QUIZ_MIX_CFPT)).toEqual(['m1', 'n1', 'n2']);
    expect(quizPool(cats, 'nope')).toEqual([]);
  });
  it('reads the category of a question id', () => {
    expect(quizCategoryOf('quiz-m114-007')).toBe('m114');
    expect(quizCategoryOf('quiz-js-001')).toBe('js');
    expect(quizCategoryOf('quiz-m245p-gen-20261211-03')).toBe('m245p');
  });
});

describe('records', () => {
  it('keeps the best solo score per category and mode', () => {
    const r = quizRecords([
      { category: 'php', mode: 'classic', score: 500, date: '2026-12-01' },
      { category: 'php', mode: 'classic', score: 900, date: '2026-12-02' },
      { category: 'php', mode: 'classic', score: 900, date: '2026-12-03' },
      { category: 'php', mode: 'blitz', score: 1200, date: '2026-12-02' },
      { category: 'sql', mode: 'classic', score: 5000, date: '2026-12-02', multi: { rank: 1, players: 2 } },
    ]);
    expect(r).toEqual([
      { category: 'php', mode: 'blitz', score: 1200, date: '2026-12-02' },
      { category: 'php', mode: 'classic', score: 900, date: '2026-12-02' },
    ]);
  });
});
