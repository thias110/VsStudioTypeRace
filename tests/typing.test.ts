import { describe, expect, it } from 'vitest';
import { MAX_ERROR_RUN, MAX_TRANSITION_MS, PACE_CHECKPOINTS, TypingSession, addTransition, checkpointLength, limitBigrams, paceCheckpoints } from '../src/engine/typing.ts';

describe('TypingSession', () => {
  it('finishes when the whole text is typed correctly', () => {
    const s = new TypingSession('a => b;');
    s.type('a => b;', 1000);
    const snap = s.snapshot();
    expect(snap.finished).toBe(true);
    expect(snap.correctKeystrokes).toBe(7);
    expect(snap.totalKeystrokes).toBe(7);
    expect(s.accuracy()).toBe(1);
  });

  it('is case sensitive', () => {
    const s = new TypingSession('Foo');
    s.type('f', 0);
    expect(s.snapshot().errorIndex).toBe(0);
    expect(s.snapshot().errorsByChar).toEqual({ F: 1 });
  });

  it('blocks progress after a mistake until it is erased (TypeRacer style)', () => {
    const s = new TypingSession('abc');
    s.type('axc', 0);
    let snap = s.snapshot();
    expect(snap.errorIndex).toBe(1);
    expect(snap.correctLength).toBe(1);
    expect(snap.finished).toBe(false);
    // Typing the right characters after the mistake does not count as correct.
    expect(snap.correctKeystrokes).toBe(1);

    s.backspace();
    s.backspace();
    snap = s.snapshot();
    expect(snap.errorIndex).toBe(-1);
    expect(snap.typed).toBe('a');

    s.type('bc', 10);
    snap = s.snapshot();
    expect(snap.finished).toBe(true);
    expect(snap.totalKeystrokes).toBe(5);
    expect(snap.correctKeystrokes).toBe(3);
    expect(s.accuracy()).toBeCloseTo(3 / 5);
  });

  it('counts the error against the expected character, once per divergence', () => {
    const s = new TypingSession('{}');
    s.type('[[', 0);
    expect(s.snapshot().errorsByChar).toEqual({ '{': 1 });
  });

  it('respects newlines and indentation', () => {
    const s = new TypingSession('if (x) {\n    y();\n}');
    s.type('if (x) {\n  ', 0);
    expect(s.snapshot().errorIndex).toBe(-1);
    s.type('y', 0);
    expect(s.snapshot().errorIndex).toBe(11);
  });

  it('Tab types the expected indentation, up to 4 spaces', () => {
    const s = new TypingSession('{\n        x\n}');
    s.type('{\n', 0);
    s.tab(0);
    expect(s.snapshot().typed).toBe('{\n    ');
    s.tab(0);
    expect(s.snapshot().typed).toBe('{\n        ');
    expect(s.snapshot().errorIndex).toBe(-1);
  });

  it('Tab only types the remaining spaces (2-space YAML indent)', () => {
    const s = new TypingSession('a:\n  b: 1');
    s.type('a:\n', 0);
    s.tab(0);
    expect(s.snapshot().typed).toBe('a:\n  ');
    expect(s.snapshot().errorIndex).toBe(-1);
  });

  it('Tab where no space is expected is a mistake', () => {
    const s = new TypingSession('ab');
    s.tab(0);
    expect(s.snapshot().errorIndex).toBe(0);
  });

  it('ignores input after too many wrong characters', () => {
    const s = new TypingSession('abcdefghijklmnop');
    s.type('x'.repeat(MAX_ERROR_RUN + 5), 0);
    expect(s.snapshot().typed.length).toBe(MAX_ERROR_RUN);
    expect(s.snapshot().totalKeystrokes).toBe(MAX_ERROR_RUN);
  });

  it('never types past the end of the text', () => {
    const s = new TypingSession('ab');
    s.type('axyz', 0);
    expect(s.snapshot().typed).toBe('ax');
  });

  it('Ctrl+Backspace erases the current word', () => {
    const s = new TypingSession('return $a;');
    s.type('return $q', 0);
    s.backspaceWord();
    expect(s.snapshot().typed).toBe('return ');
    expect(s.snapshot().errorIndex).toBe(-1);
  });

  it('ignores input and backspace once finished', () => {
    const s = new TypingSession('a');
    s.type('a', 0);
    s.backspace();
    s.type('b', 0);
    expect(s.snapshot().typed).toBe('a');
  });

  it('measures time from the first keystroke to the end', () => {
    const s = new TypingSession('abcde');
    expect(s.elapsedMs(5000)).toBe(0);
    s.type('ab', 1000);
    expect(s.elapsedMs(4000)).toBe(3000);
    s.type('cde', 13_000);
    expect(s.elapsedMs(99_000)).toBe(12_000);
    // 5 chars = 1 word in 12 s -> 5 WPM
    expect(s.wpm(99_000)).toBeCloseTo(5);
  });

  it('live WPM only counts the correct prefix', () => {
    const s = new TypingSession('abcdefghij');
    s.type('abcde', 0);
    s.type('x', 60_000);
    // 5 correct chars in one minute = 1 WPM
    expect(s.wpm(60_000)).toBeCloseTo(1);
  });

  it('rejects an empty text', () => {
    expect(() => new TypingSession('')).toThrow();
  });

  it('reports when input is blocked after MAX_ERROR_RUN characters past a mistake', () => {
    const s = new TypingSession('abcdefghijklmnop');
    s.type('x', 0);
    expect(s.snapshot().blocked).toBe(false);
    s.type('y'.repeat(MAX_ERROR_RUN - 1), 0);
    expect(s.snapshot().blocked).toBe(true);
    s.backspace();
    expect(s.snapshot().blocked).toBe(false);
  });

  it('is never blocked without a mistake', () => {
    const s = new TypingSession('a'.repeat(MAX_ERROR_RUN * 2));
    s.type('a'.repeat(MAX_ERROR_RUN + 1), 0);
    expect(s.snapshot().blocked).toBe(false);
  });
});

describe('typing log', () => {
  it('measures the gap between two consecutive correct keys, per bigram', () => {
    const s = new TypingSession('a->b');
    s.type('a', 1000);
    s.type('-', 1100);
    s.type('>', 1500);
    s.type('b', 1600);
    expect(s.log().slowBigrams).toEqual({ 'a-': { totalMs: 100, count: 1 }, '->': { totalMs: 400, count: 1 }, '>b': { totalMs: 100, count: 1 } });
  });

  it('adds up repeated bigrams', () => {
    const s = new TypingSession('=>=>');
    [0, 200, 300, 600].forEach((t, i) => s.type('=>=>'[i], t));
    expect(s.log().slowBigrams['=>']).toEqual({ totalMs: 500, count: 2 });
    expect(s.log().slowBigrams['>=']).toEqual({ totalMs: 100, count: 1 });
  });

  it('ignores pauses longer than MAX_TRANSITION_MS', () => {
    const s = new TypingSession('abc');
    s.type('a', 0);
    s.type('b', MAX_TRANSITION_MS + 1);
    s.type('c', MAX_TRANSITION_MS + 101);
    expect(s.log().slowBigrams).toEqual({ bc: { totalMs: 100, count: 1 } });
    // Exactly the limit still counts.
    const log = {};
    expect(addTransition(log, 'xy', MAX_TRANSITION_MS)).toBe(true);
    expect(addTransition(log, 'xy', -5)).toBe(false);
  });

  it('does not measure a transition through a mistake or a Backspace', () => {
    const s = new TypingSession('abc');
    s.type('a', 0);
    s.type('x', 100);
    s.backspace();
    s.type('b', 900);
    s.type('c', 1000);
    expect(s.log().slowBigrams).toEqual({ bc: { totalMs: 100, count: 1 } });
  });

  it('does not measure the inside of a batch (Tab, composed text)', () => {
    const s = new TypingSession('x\n    y');
    s.type('x', 0);
    s.type('\n', 200);
    s.tab(500);
    s.type('y', 650);
    // \n -> first space measured (300 ms), the 3 other spaces typed at once are not.
    expect(s.log().slowBigrams).toEqual({ 'x\n': { totalMs: 200, count: 1 }, '\n ': { totalMs: 300, count: 1 }, ' y': { totalMs: 150, count: 1 } });
  });

  it('keeps only the slowest bigrams when there are too many', () => {
    const small = { ab: { totalMs: 10.4, count: 1 }, cd: { totalMs: 30, count: 2 } };
    const big: Record<string, { totalMs: number; count: number }> = {};
    for (let i = 0; i < 300; i++) big[`${i}`] = { totalMs: i * 10, count: 2 };
    const kept = limitBigrams(big, 200);
    expect(Object.keys(kept)).toHaveLength(200);
    expect(kept['299']).toEqual({ totalMs: 2990, count: 2 });
    expect(kept['99']).toBeUndefined();
    expect(limitBigrams(small)).toEqual({ cd: { totalMs: 30, count: 2 }, ab: { totalMs: 10, count: 1 } });
  });

  it('records 10 pace checkpoints once the text is finished', () => {
    const text = 'abcdefghijklmnopqrst';
    const s = new TypingSession(text);
    [...text].forEach((ch, i) => s.type(ch, 1000 + i * 100 + (i >= 10 ? 1000 : 0)));
    const pace = s.log().paceCheckpointsMs!;
    expect(pace).toHaveLength(PACE_CHECKPOINTS);
    // 2 characters per checkpoint; a 1 s pause before the 11th character.
    expect(pace).toEqual([100, 300, 500, 700, 900, 2100, 2300, 2500, 2700, 2900]);
    expect(pace.at(-1)).toBe(s.elapsedMs(0));
  });

  it('has no checkpoints before the end, and handles texts shorter than 10 characters', () => {
    const s = new TypingSession('ls -la');
    s.type('ls', 0);
    expect(s.log().paceCheckpointsMs).toBeNull();
    s.type(' -la', 400);
    const pace = s.log().paceCheckpointsMs!;
    expect(pace).toHaveLength(10);
    expect(pace.every((v, i) => i === 0 || v >= pace[i - 1])).toBe(true);
    expect(checkpointLength(1, 6)).toBe(1);
    expect(checkpointLength(10, 6)).toBe(6);
  });

  it('builds checkpoints from the first time each prefix length is reached', () => {
    expect(paceCheckpoints([undefined, 10, 20], 2, 10, 2)).toEqual([0, 10]);
    expect(paceCheckpoints([undefined, 10], 2, 10, 2)).toBeNull();
  });
});
