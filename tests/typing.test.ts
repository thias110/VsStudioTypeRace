import { describe, expect, it } from 'vitest';
import { MAX_ERROR_RUN, TypingSession } from '../src/engine/typing.ts';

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
