import { describe, expect, it } from 'vitest';
import { clockText, configLabel, graceText, placeLabel, resultVerdict, secondsLeft, startSignal } from '../src/net/race-view.ts';

describe('race view', () => {
  it('lights one more red light each second, then all green', () => {
    expect(startSignal(3000)).toEqual({ lights: 1, go: false, text: '3' });
    expect(startSignal(2001)).toEqual({ lights: 1, go: false, text: '3' });
    expect(startSignal(2000)).toEqual({ lights: 2, go: false, text: '2' });
    expect(startSignal(500)).toEqual({ lights: 3, go: false, text: '1' });
    expect(startSignal(0)).toEqual({ lights: 3, go: true, text: 'Partez !' });
    expect(startSignal(-5000).go).toBe(true);
    // A late clock (more than 3 s left): still three at most.
    expect(startSignal(4500)).toEqual({ lights: 1, go: false, text: '3' });
    expect([3000, 1200, 10, -10].map(secondsLeft)).toEqual([3, 2, 1, 0]);
  });

  it('shows the time left after the first arrival and the race clock', () => {
    expect(graceText(null, 0)).toBe('');
    expect(graceText(46_000, 1_000)).toBe('Fin de la course dans 45 s');
    expect(graceText(1_000, 2_000)).toBe('Fin de la course dans 0 s');
    expect(clockText(7_900)).toBe('0:07');
    expect(clockText(102_000)).toBe('1:42');
  });

  it('describes the settings and the places', () => {
    expect(configLabel({ family: 'code', source: 'php', schoolOnly: true, difficulty: '1' })).toBe('Extraits PHP, courts, style école');
    expect(configLabel({ family: 'commands', source: 'all', schoolOnly: true, difficulty: 'all' })).toBe('Commandes tous modules, toutes longueurs');
    expect(placeLabel(1, 'finished')).toBe('1er');
    expect(placeLabel(null, 'dnf')).toBe('non classé');
    expect(placeLabel(null, 'left')).toBe('parti');
    expect(resultVerdict(1, 3, 'finished')).toBe('Victoire ! Tu termines 1er sur 3.');
    expect(resultVerdict(2, 3, 'finished')).toBe('Tu termines 2e sur 3.');
    expect(resultVerdict(null, 3, 'dnf')).toBe('Pas classé : le temps était écoulé.');
    expect(resultVerdict(null, 3, null)).toBe('Course terminée.');
  });
});
