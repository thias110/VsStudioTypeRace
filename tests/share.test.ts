import { describe, expect, it } from 'vitest';
import { recordLine, shareCard, shareDate, shareSeconds, shareText } from '../src/engine/share.ts';
import type { ShortcutShare, TypingShare } from '../src/engine/share.ts';

const typing: TypingShare = {
  kind: 'typing', family: 'Code', source: 'PHP', title: 'Route Slim GET', wpm: 52.4, accuracy: 0.9712,
  durationMs: 34_210, record: { kind: 'record', gainedMs: 1200 }, day: '2026-11-24',
};

const shortcuts: ShortcutShare = {
  kind: 'shortcuts', ide: 'VS Code', context: 'révision du jour', correct: 8, attempts: 10, averageCorrectMs: 1420, day: '2026-11-24',
};

describe('shareText', () => {
  it('formats a typing result, record included', () => {
    expect(shareText(typing)).toBe([
      'VsStudioTypeRace · Code PHP',
      'Extrait : Route Slim GET',
      'Vitesse : 52 mots/min',
      'Précision : 97 %',
      'Temps : 34.2 s',
      'Nouveau record battu (1.20 s de mieux)',
      '24.11.2026',
    ].join('\n'));
  });

  it('names a command line as such', () => {
    expect(shareText({ ...typing, family: 'Commandes', source: 'Git', title: 'git status' }).split('\n').slice(0, 2)).toEqual([
      'VsStudioTypeRace · Commandes Git',
      'Commande : git status',
    ]);
  });

  it('says when the record is not beaten, or set for the first time', () => {
    expect(recordLine({ kind: 'slower', lostMs: 3456 })).toBe('Record non battu (3.46 s derrière)');
    expect(recordLine({ kind: 'first' })).toBe('Premier passage : record établi');
  });

  it('formats a shortcut session', () => {
    expect(shareText(shortcuts)).toBe([
      'VsStudioTypeRace · Raccourcis VS Code (révision du jour)',
      'Réussis : 8 / 10 (80 %)',
      'Temps moyen (réussis) : 1.42 s',
      '24.11.2026',
    ].join('\n'));
    expect(shareText({ ...shortcuts, context: '', correct: 0, attempts: 0 })).toContain('Réussis : 0 / 0 (0 %)\nTemps moyen (réussis) : –');
  });

  it('formats seconds and dates like the app', () => {
    expect(shareSeconds(950)).toBe('0.95 s');
    expect(shareSeconds(61_000)).toBe('61.0 s');
    expect(shareDate('2026-01-05')).toBe('05.01.2026');
  });
});

describe('shareCard', () => {
  it('puts the speed first for a typing result', () => {
    const c = shareCard(typing);
    expect(c.main).toEqual({ value: '52', unit: 'mots par minute' });
    expect(c.figures.map((f) => f.value)).toEqual(['97 %', '34.2 s']);
    expect(c.good).toBe(true);
    expect(shareCard({ ...typing, record: { kind: 'slower', lostMs: 10 } }).good).toBe(false);
  });

  it('shows the score of a shortcut session', () => {
    const c = shareCard({ ...shortcuts, correct: 10 });
    expect(c.main.value).toBe('10/10');
    expect(c.title).toBe('Révision du jour');
    expect(c.verdict).toBe('Sans faute');
  });
});
