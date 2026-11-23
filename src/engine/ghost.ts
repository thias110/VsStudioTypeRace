// The "ghost": the user's own best run on the same snippet, replayed as a marker
// on the progress track. The user races against it, never against other people.

export interface RunLike {
  itemId: string;
  durationMs: number;
  wpm: number;
}

/** Fastest earlier run on this item (shortest time), or null when it was never finished. */
export function personalBest<T extends RunLike>(runs: readonly T[], itemId: string): T | null {
  let best: T | null = null;
  for (const r of runs) {
    if (r.itemId === itemId && r.durationMs > 0 && (best === null || r.durationMs < best.durationMs)) best = r;
  }
  return best;
}

/**
 * Where the ghost is on the track after `elapsedMs`, from 0 to 1.
 * The best run is assumed to have a steady pace (the session log keeps no per-key timing).
 */
export function ghostProgress(best: Pick<RunLike, 'durationMs'> | null, elapsedMs: number): number | null {
  if (!best || best.durationMs <= 0) return null;
  return Math.min(1, Math.max(0, elapsedMs / best.durationMs));
}

export type BestComparison =
  | { kind: 'first' }
  | { kind: 'record'; gainedMs: number }
  | { kind: 'slower'; lostMs: number };

/** How a finished run compares with the previous best (computed before saving the run). */
export function compareToBest(durationMs: number, best: Pick<RunLike, 'durationMs'> | null): BestComparison {
  if (!best) return { kind: 'first' };
  if (durationMs < best.durationMs) return { kind: 'record', gainedMs: best.durationMs - durationMs };
  return { kind: 'slower', lostMs: durationMs - best.durationMs };
}
