// Small pure helpers of the multiplayer client and server: clock offset (simplified NTP),
// smooth positions between two server states, rate limit, screen reader announcements.
import { ordinal } from './protocol.ts';
import type { RacerView } from './protocol.ts';

// ----- clock: server time seen from the client -----

export interface ClockSample {
  /** Round trip of the ping, in ms. */
  rtt: number;
  /** serverTime - localTime. */
  offset: number;
}

/** One ping/pong: the server answered at `serverNow`, halfway through the round trip. */
export function clockSample(clientSentAt: number, serverNow: number, clientReceivedAt: number): ClockSample {
  const rtt = Math.max(0, clientReceivedAt - clientSentAt);
  return { rtt, offset: serverNow - (clientSentAt + rtt / 2) };
}

/** Keeps the last samples; the offset is the one of the shortest round trip (least uncertain). */
export class ClockSync {
  private samples: ClockSample[] = [];
  private readonly keep: number;

  constructor(keep = 5) {
    this.keep = keep;
  }

  add(sample: ClockSample): void {
    this.samples.push(sample);
    if (this.samples.length > this.keep) this.samples.shift();
  }

  get ready(): boolean {
    return this.samples.length > 0;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  best(): ClockSample | null {
    return this.samples.reduce<ClockSample | null>((b, s) => (b === null || s.rtt < b.rtt ? s : b), null);
  }

  /** Server time for a local time (the local time when nothing was measured yet). */
  toServer(localNow: number): number {
    return localNow + (this.best()?.offset ?? 0);
  }

  toLocal(serverTime: number): number {
    return serverTime - (this.best()?.offset ?? 0);
  }
}

// ----- smooth positions between the server states (10 per second) -----

/** Values of one player over time (server ms), read slightly in the past and interpolated. */
export class SampleBuffer {
  private points: { t: number; v: number }[] = [];
  private readonly max: number;

  constructor(max = 20) {
    this.max = max;
  }

  push(t: number, v: number): void {
    const last = this.points.at(-1);
    if (last && t <= last.t) {
      // Same or older state (duplicate, out of order): the newest value wins at that time.
      if (t === last.t) last.v = v;
      return;
    }
    this.points.push({ t, v });
    if (this.points.length > this.max) this.points.shift();
  }

  get latest(): number | null {
    return this.points.at(-1)?.v ?? null;
  }

  /** Linear interpolation at `t`; before the first point its value, after the last one held. */
  valueAt(t: number): number | null {
    const p = this.points;
    if (p.length === 0) return null;
    if (t <= p[0].t) return p[0].v;
    for (let i = p.length - 1; i > 0; i--) {
      const a = p[i - 1];
      const b = p[i];
      if (t >= a.t && t <= b.t) return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
    }
    return p[p.length - 1].v;
  }

  clear(): void {
    this.points = [];
  }
}

/** Moves `current` towards `target` (exponential easing, frame-rate independent). */
export function approach(current: number, target: number, dtMs: number, tauMs = 90): number {
  if (dtMs <= 0) return current;
  if (tauMs <= 0) return target;
  const next = target + (current - target) * Math.exp(-dtMs / tauMs);
  return Math.abs(next - target) < 1e-4 ? target : next;
}

// ----- rate limit (token bucket) -----

export class RateLimiter {
  private tokens: number;
  private last: number;
  private readonly perSecond: number;
  private readonly burst: number;

  constructor(perSecond: number, now: number, burst = perSecond) {
    this.perSecond = perSecond;
    this.burst = burst;
    this.tokens = burst;
    this.last = now;
  }

  /** True when the message is allowed (and counted). */
  take(now: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = Math.max(this.last, now);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

// ----- screen reader announcements (events, never every state) -----

export interface AnnounceState {
  /** Racers already announced as finished or out. */
  done: Set<string>;
  leaderId: string | null;
  /** When the leader was last announced (ms), to avoid a stream of changes. */
  leaderAnnouncedAt: number;
  graceAnnounced: boolean;
}

export function emptyAnnounceState(): AnnounceState {
  return { done: new Set(), leaderId: null, leaderAnnouncedAt: -Infinity, graceAnnounced: false };
}

/** A new leader is said at most this often. */
export const LEADER_ANNOUNCE_INTERVAL_MS = 10_000;

function who(r: RacerView, youId: string): string {
  return r.id === youId ? 'Tu' : r.name;
}

/**
 * What to read out after a new race state: arrivals, players out, the start of the last
 * 45 seconds, and a new leader (at most every LEADER_ANNOUNCE_INTERVAL_MS). Mutates `state`.
 */
export function raceAnnouncements(state: AnnounceState, racers: readonly RacerView[], deadlineAt: number | null, youId: string, now: number, graceSeconds: number): string[] {
  const out: string[] = [];
  for (const r of racers) {
    if (state.done.has(r.id)) continue;
    if (r.status === 'finished' && r.rank !== null) {
      state.done.add(r.id);
      const you = r.id === youId;
      out.push(`${who(r, youId)} ${you ? 'arrives' : 'arrive'} ${ordinal(r.rank)}, ${Math.round(r.wpm)} mots par minute.`);
    } else if (r.status === 'left' || r.status === 'dnf') {
      state.done.add(r.id);
      out.push(`${r.name} ${r.status === 'left' ? 'a quitté la course' : 'n\'a pas terminé'}.`);
    }
  }
  if (deadlineAt !== null && !state.graceAnnounced) {
    state.graceAnnounced = true;
    if (!racers.every((r) => r.status !== 'racing')) out.push(`Premier arrivé : il reste ${graceSeconds} secondes aux autres.`);
  }
  const leader = racers.find((r) => r.status === 'racing' || r.status === 'finished');
  const noFinish = !racers.some((r) => r.status === 'finished');
  if (leader && noFinish && leader.chars > 0 && leader.id !== state.leaderId && now - state.leaderAnnouncedAt >= LEADER_ANNOUNCE_INTERVAL_MS) {
    state.leaderId = leader.id;
    state.leaderAnnouncedAt = now;
    out.push(leader.id === youId ? 'Tu es en tête.' : `${leader.name} est en tête.`);
  }
  return out;
}
