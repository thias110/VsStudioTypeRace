// Pure scoring helpers. Same definitions as TypeRacer (see docs/04-typing-log.md).

/** Words per minute: one "word" is 5 characters. Returns 0 for empty or instant input. */
export function wpm(chars: number, elapsedMs: number): number {
  if (chars <= 0 || elapsedMs <= 0) return 0;
  return chars / 5 / (elapsedMs / 60_000);
}

/** Share of correct keystrokes, between 0 and 1. A corrected mistake still counts as a miss. */
export function accuracy(correctKeystrokes: number, totalKeystrokes: number): number {
  if (totalKeystrokes <= 0) return 1;
  return correctKeystrokes / totalKeystrokes;
}

export function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function round(value: number, decimals = 0): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}
