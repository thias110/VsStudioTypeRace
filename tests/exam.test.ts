import { describe, expect, it } from 'vitest';
import {
  SHORTCUT_EXAM_LENGTH,
  acceleratedClock,
  addShortcutAnswer,
  addTypingItem,
  createExam,
  dueAnnouncement,
  examVerdict,
  finishExam,
  formatCountdown,
  minutesToMs,
  remainingMs,
  spokenRemaining,
  startExam,
  tick,
} from '../src/engine/exam.ts';
import type { ExamTypingItem } from '../src/engine/exam.ts';

const THREE = minutesToMs(3);

function snippet(total: number, correct: number, finished = true, typedChars = correct): ExamTypingItem {
  return { itemId: `x${total}-${correct}`, finished, typedChars, chars: typedChars, totalKeystrokes: total, correctKeystrokes: correct, durationMs: 1000 };
}

describe('exam state machine', () => {
  it('waits, runs, then ends when the time is up', () => {
    let e = createExam('code', THREE);
    expect(e.phase).toBe('ready');
    expect(remainingMs(e, 50_000)).toBe(THREE);
    e = startExam(e, 1000);
    expect(e.phase).toBe('running');
    expect(remainingMs(e, 61_000)).toBe(120_000);
    e = tick(e, 180_999);
    expect(e.phase).toBe('running');
    e = tick(e, 181_000);
    expect(e.phase).toBe('finished');
    expect(e.end).toBe('time');
    expect(e.endedAt).toBe(181_000);
    // A late tick never stretches the exam beyond its duration.
    expect(finishExam(startExam(createExam('code', THREE), 0), 999_999, 'time').endedAt).toBe(THREE);
    expect(remainingMs(e, 500_000)).toBe(0);
  });

  it('starts only once and ignores items outside a running exam', () => {
    const ready = createExam('commands', THREE);
    expect(addTypingItem(ready, snippet(10, 10))).toBe(ready);
    const running = startExam(ready, 0);
    expect(startExam(running, 500)).toBe(running);
    const one = addTypingItem(running, snippet(10, 10));
    expect(one.typing).toHaveLength(1);
    // The unfinished snippet cut by the time is still added after the end.
    const ended = finishExam(one, 10_000, 'time');
    expect(addTypingItem(ended, snippet(5, 5, false)).typing).toHaveLength(2);
    expect(addTypingItem(ended, snippet(5, 5, true)).typing).toHaveLength(1);
  });

  it('ends a shortcut exam once every planned question is answered', () => {
    let e = startExam(createExam('shortcuts', THREE), 0);
    expect(e.planned).toBe(SHORTCUT_EXAM_LENGTH);
    for (let i = 0; i < SHORTCUT_EXAM_LENGTH - 1; i++) e = addShortcutAnswer(e, { shortcutId: `s${i}`, correct: true, timeMs: 900 }, i * 1000);
    expect(e.phase).toBe('running');
    e = addShortcutAnswer(e, { shortcutId: 'last', correct: false, timeMs: 900 }, 20_000);
    expect(e.phase).toBe('finished');
    expect(e.end).toBe('completed');
    expect(addShortcutAnswer(e, { shortcutId: 'late', correct: true, timeMs: 1 }, 21_000).shortcuts).toHaveLength(SHORTCUT_EXAM_LENGTH);
  });

  it('rejects a zero duration', () => {
    expect(() => createExam('code', 0)).toThrow();
  });
});

describe('exam verdict', () => {
  it('passes a typing exam at 90 % accuracy, unfinished snippet included', () => {
    let e = startExam(createExam('code', THREE), 0);
    e = addTypingItem(e, snippet(100, 92));
    e = addTypingItem(e, snippet(50, 43));
    e = finishExam(e, THREE, 'time');
    e = addTypingItem(e, snippet(50, 45, false, 40));
    const v = examVerdict(e);
    expect(v.score).toBeCloseTo(180 / 200);
    expect(v.passed).toBe(true);
    expect(v.done).toBe(2);
    expect(v.total).toBe(3);
    // (92 + 43 + 40) correct characters / 5 / 3 minutes.
    expect(v.wpm).toBeCloseTo(175 / 5 / 3);
  });

  it('fails below 90 % or without any keystroke', () => {
    let e = startExam(createExam('commands', THREE), 0);
    e = addTypingItem(e, snippet(100, 89));
    expect(examVerdict(finishExam(e, 60_000, 'quit')).passed).toBe(false);
    expect(examVerdict(finishExam(startExam(createExam('code', THREE), 0), THREE, 'time'))).toMatchObject({ passed: false, score: 0, total: 0 });
  });

  it('counts unanswered shortcut questions as wrong (80 % of 15 = 12 right answers)', () => {
    let e = startExam(createExam('shortcuts', THREE), 0);
    for (let i = 0; i < 12; i++) e = addShortcutAnswer(e, { shortcutId: `s${i}`, correct: true, timeMs: 500 }, i);
    e = finishExam(e, THREE, 'time');
    expect(examVerdict(e)).toMatchObject({ passed: true, done: 12, total: 15, score: 0.8 });
    let f = startExam(createExam('shortcuts', THREE), 0);
    for (let i = 0; i < 15; i++) f = addShortcutAnswer(f, { shortcutId: `s${i}`, correct: i < 11, timeMs: 500 }, i);
    expect(examVerdict(f)).toMatchObject({ passed: false, done: 11, total: 15 });
  });
});

describe('countdown', () => {
  it('formats minutes and seconds, rounded up', () => {
    expect(formatCountdown(THREE)).toBe('3:00');
    expect(formatCountdown(179_001)).toBe('3:00');
    expect(formatCountdown(179_000)).toBe('2:59');
    expect(formatCountdown(5_000)).toBe('0:05');
    expect(formatCountdown(-10)).toBe('0:00');
  });

  it('announces every minute, then 30 and 10 seconds, never twice', () => {
    const five = minutesToMs(5);
    expect(dueAnnouncement(five, null, five)).toBeNull();
    expect(dueAnnouncement(240_000, null, five)).toBe(240_000);
    expect(dueAnnouncement(239_000, 240_000, five)).toBeNull();
    expect(dueAnnouncement(180_000, 240_000, five)).toBe(180_000);
    // A late tick (tab in the background) reads out only the latest moment.
    expect(dueAnnouncement(25_000, 180_000, five)).toBe(30_000);
    expect(dueAnnouncement(9_000, 30_000, five)).toBe(10_000);
    expect(dueAnnouncement(0, 10_000, five)).toBeNull();
    // A 3-minute exam does not announce 4 minutes.
    expect(dueAnnouncement(170_000, null, THREE)).toBeNull();
    expect(dueAnnouncement(120_000, null, THREE)).toBe(120_000);
  });

  it('reads the remaining time out in French', () => {
    expect(spokenRemaining(120_000)).toBe('Il reste 2 minutes.');
    expect(spokenRemaining(60_000)).toBe('Il reste 1 minute.');
    expect(spokenRemaining(30_000)).toBe('Il reste 30 secondes.');
  });

  it('can run an injected clock faster (development only)', () => {
    let t = 1000;
    const clock = acceleratedClock(() => t, 20);
    expect(clock()).toBe(1000);
    t = 2000;
    expect(clock()).toBe(21_000);
  });
});
