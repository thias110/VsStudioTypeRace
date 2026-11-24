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

/** What the ghost needs from the best run; checkpoints and length are absent from older runs. */
export interface GhostRun {
  durationMs: number;
  /** Elapsed time at 10 %, 20 %… 100 % of the text (see typing.ts). */
  paceCheckpointsMs?: readonly number[];
  /** Length of the text, to place each checkpoint exactly (ceil(i × chars / n) characters). */
  chars?: number;
}

/** Share of the text typed at checkpoint `i` of `n` (same rounding as typing.ts checkpointLength). */
function checkpointShare(i: number, n: number, chars: number | undefined): number {
  if (!chars || chars <= 0) return i / n;
  return Math.max(1, Math.min(chars, Math.ceil((i * chars) / n))) / chars;
}

/** Usable checkpoints: at least two, never decreasing, all within the duration of the run. */
function usableCheckpoints(best: GhostRun): readonly number[] | null {
  const pace = best.paceCheckpointsMs;
  if (!pace || pace.length < 2) return null;
  const ok = pace.every((t, i) => Number.isFinite(t) && t >= 0 && t <= best.durationMs && (i === 0 || t >= pace[i - 1]));
  return ok ? pace : null;
}

/**
 * Where the ghost is on the track after `elapsedMs`, from 0 to 1.
 * With pace checkpoints, the ghost follows the real pace of the best run (linear between two
 * checkpoints: it slows down where the user slowed down). Without (older runs), a steady pace.
 */
export function ghostProgress(best: GhostRun | null, elapsedMs: number): number | null {
  if (!best || best.durationMs <= 0) return null;
  const t = Math.max(0, elapsedMs);
  if (t >= best.durationMs) return 1;
  const pace = usableCheckpoints(best);
  if (!pace) return Math.min(1, t / best.durationMs);
  const n = pace.length;
  let prevT = 0;
  let prevShare = 0;
  for (let i = 0; i < n; i++) {
    const share = checkpointShare(i + 1, n, best.chars);
    if (t <= pace[i]) {
      const span = pace[i] - prevT;
      return span <= 0 ? share : prevShare + ((share - prevShare) * (t - prevT)) / span;
    }
    prevT = pace[i];
    prevShare = share;
  }
  // Last checkpoint earlier than the duration (rounding): finish the track linearly.
  return Math.min(1, prevShare + ((1 - prevShare) * (t - prevT)) / Math.max(1, best.durationMs - prevT));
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
