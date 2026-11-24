import { describe, expect, it } from 'vitest';
import { axisIntervals, nearestIndex, niceCeil, timeTicks } from '../src/stats/chart.ts';

describe('chart helpers', () => {
  it('rounds the top of the axis up to a round number', () => {
    expect(niceCeil(47)).toBe(50);
    expect(niceCeil(50)).toBe(50);
    expect(niceCeil(51)).toBe(60);
    expect(niceCeil(64)).toBe(80);
    expect(niceCeil(1.7)).toBe(2);
    expect(niceCeil(2.2)).toBe(2.5);
    expect(niceCeil(0)).toBe(1);
  });

  it('splits the y axis into round steps', () => {
    expect(axisIntervals(0, 100)).toBe(4); // 25
    expect(axisIntervals(0, 5)).toBe(5); // 1
    expect(axisIntervals(0, 50)).toBe(5); // 10
    expect(axisIntervals(80, 100)).toBe(4); // 5
    expect(axisIntervals(0, 2.5)).toBe(5); // 0.5
    expect(axisIntervals(0, 80)).toBe(4); // 20
  });

  it('spreads the time ticks evenly, one tick for a single moment', () => {
    expect(timeTicks(0, 100, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(timeTicks(42, 42, 5)).toEqual([42]);
  });

  it('finds the point closest to the mouse', () => {
    const xs = [10, 20, 40, 80];
    expect(nearestIndex(xs, 0)).toBe(0);
    expect(nearestIndex(xs, 29)).toBe(1);
    expect(nearestIndex(xs, 31)).toBe(2);
    expect(nearestIndex(xs, 500)).toBe(3);
    expect(nearestIndex([], 5)).toBe(-1);
  });
});
