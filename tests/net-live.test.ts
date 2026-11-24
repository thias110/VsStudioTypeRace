import { describe, expect, it } from 'vitest';
import { ClockSync, RateLimiter, SampleBuffer, approach, clockSample, emptyAnnounceState, raceAnnouncements } from '../src/net/live.ts';
import type { RacerView } from '../src/net/protocol.ts';
import { TypingSession } from '../src/engine/typing.ts';

describe('clock', () => {
  it('estimates the offset at the middle of the round trip', () => {
    // Sent at 1000, answered at server 5050, received at 1100: offset 5050 - 1050.
    expect(clockSample(1000, 5050, 1100)).toEqual({ rtt: 100, offset: 4000 });
  });

  it('keeps the sample with the shortest round trip among the last ones', () => {
    const c = new ClockSync(3);
    expect(c.ready).toBe(false);
    expect(c.toServer(10)).toBe(10);
    c.add({ rtt: 80, offset: 1000 });
    c.add({ rtt: 20, offset: 1010 });
    c.add({ rtt: 50, offset: 990 });
    expect(c.best()).toEqual({ rtt: 20, offset: 1010 });
    expect(c.toServer(0)).toBe(1010);
    expect(c.toLocal(1010)).toBe(0);
    // The best sample falls out of the window after 3 newer ones.
    c.add({ rtt: 60, offset: 1 });
    c.add({ rtt: 70, offset: 2 });
    c.add({ rtt: 40, offset: 3 });
    expect(c.best()?.offset).toBe(3);
    expect(c.sampleCount).toBe(3);
  });
});

describe('SampleBuffer', () => {
  it('interpolates between states and holds after the last one', () => {
    const b = new SampleBuffer();
    expect(b.valueAt(0)).toBeNull();
    b.push(100, 0);
    b.push(200, 10);
    b.push(300, 30);
    expect(b.valueAt(50)).toBe(0);
    expect(b.valueAt(150)).toBe(5);
    expect(b.valueAt(250)).toBe(20);
    expect(b.valueAt(1000)).toBe(30);
    expect(b.latest).toBe(30);
  });

  it('ignores out-of-order states and caps its size', () => {
    const b = new SampleBuffer(3);
    b.push(100, 1);
    b.push(50, 9);
    b.push(100, 2);
    expect(b.valueAt(100)).toBe(2);
    for (let t = 200; t <= 600; t += 100) b.push(t, t);
    expect(b.valueAt(0)).toBe(400);
  });
});

describe('approach', () => {
  it('eases towards the target, frame-rate independent', () => {
    expect(approach(0, 1, 0)).toBe(0);
    expect(approach(0, 1, 16, 0)).toBe(1);
    const once = approach(0, 1, 32, 90);
    const twice = approach(approach(0, 1, 16, 90), 1, 16, 90);
    expect(twice).toBeCloseTo(once, 10);
    expect(approach(0.99999, 1, 16)).toBe(1);
  });
});

describe('RateLimiter', () => {
  it('allows a burst, then the rate per second', () => {
    const r = new RateLimiter(20, 0);
    let allowed = 0;
    for (let i = 0; i < 30; i++) if (r.take(0)) allowed++;
    expect(allowed).toBe(20);
    expect(r.take(10)).toBe(false);
    expect(r.take(50)).toBe(true); // 50 ms = one token
    expect(r.take(50)).toBe(false);
  });
});

describe('raceAnnouncements', () => {
  const racer = (id: string, patch: Partial<RacerView> = {}): RacerView => ({ id, name: id.toUpperCase(), lane: 0, chars: 0, wpm: 0, status: 'racing', rank: null, durationMs: null, ...patch });

  it('says the leader at most every 10 s, the arrivals and the last 45 s once', () => {
    const s = emptyAnnounceState();
    expect(raceAnnouncements(s, [racer('a'), racer('b')], null, 'a', 0, 45)).toEqual([]);
    expect(raceAnnouncements(s, [racer('b', { chars: 5 }), racer('a', { chars: 3 })], null, 'a', 1000, 45)).toEqual(['B est en tête.']);
    // Leader changes quickly: not repeated before 10 s.
    expect(raceAnnouncements(s, [racer('a', { chars: 9 }), racer('b', { chars: 8 })], null, 'a', 2000, 45)).toEqual([]);
    expect(raceAnnouncements(s, [racer('a', { chars: 20 }), racer('b', { chars: 8 })], null, 'a', 11_000, 45)).toEqual(['Tu es en tête.']);
    const fin = [racer('a', { status: 'finished', rank: 1, wpm: 61.4, chars: 50 }), racer('b', { chars: 30 })];
    expect(raceAnnouncements(s, fin, 5000, 'a', 12_000, 45)).toEqual(['Tu arrives 1er, 61 mots par minute.', 'Premier arrivé : il reste 45 secondes aux autres.']);
    expect(raceAnnouncements(s, fin, 5000, 'a', 12_100, 45)).toEqual([]);
    const end = [fin[0], racer('b', { status: 'dnf', chars: 30 })];
    expect(raceAnnouncements(s, end, 5000, 'a', 60_000, 45)).toEqual(['B n\'a pas terminé.']);
  });
});

describe('TypingSession.startClock', () => {
  it('counts the time from GO, not from the first key', () => {
    const s = new TypingSession('ab');
    s.startClock(1000);
    s.type('a', 1500);
    s.type('b', 2000);
    expect(s.elapsedMs(5000)).toBe(1000);
    s.startClock(1800); // already running: ignored
    expect(s.snapshot().startedAt).toBe(1000);
  });
});
