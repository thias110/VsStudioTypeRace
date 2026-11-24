// "Copier le résultat": the end-of-session result as plain text, and the figures of the PNG
// image. Pure (no DOM, no clipboard), so the wording is tested.

export interface TypingShare {
  kind: 'typing';
  /** "Code" or "Commandes". */
  family: string;
  /** Language or module label ("PHP", "Git"…). */
  source: string;
  title: string;
  wpm: number;
  /** 0 to 1. */
  accuracy: number;
  durationMs: number;
  /** Compared to the best earlier run on the same item. */
  record: { kind: 'first' } | { kind: 'record'; gainedMs: number } | { kind: 'slower'; lostMs: number };
  /** Local day 'YYYY-MM-DD'. */
  day: string;
}

export interface ShortcutShare {
  kind: 'shortcuts';
  /** "VS Code" or "Visual Studio". */
  ide: string;
  /** What the session was ("frappe réelle", "révision du jour", "tutoriel : …"); may be empty. */
  context: string;
  correct: number;
  attempts: number;
  /** Average time of the right answers, 0 if none. */
  averageCorrectMs: number;
  day: string;
}

export type ShareInput = TypingShare | ShortcutShare;

export function shareSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

export function sharePercent(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

/** 'YYYY-MM-DD' to the Swiss '24.11.2026'. */
export function shareDate(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
}

export function recordLine(record: TypingShare['record']): string {
  if (record.kind === 'first') return 'Premier passage : record établi';
  if (record.kind === 'record') return `Nouveau record battu (${shareSeconds(record.gainedMs)} de mieux)`;
  return `Record non battu (${shareSeconds(record.lostMs)} derrière)`;
}

/** The text put in the clipboard: one fact per line, readable in a chat or a commit message. */
export function shareText(s: ShareInput): string {
  if (s.kind === 'typing') {
    return [
      `VsStudioTypeRace · ${s.family} ${s.source}`,
      `${s.family === 'Commandes' ? 'Commande' : 'Extrait'} : ${s.title}`,
      `Vitesse : ${Math.round(s.wpm)} mots/min`,
      `Précision : ${sharePercent(s.accuracy)}`,
      `Temps : ${shareSeconds(s.durationMs)}`,
      recordLine(s.record),
      shareDate(s.day),
    ].join('\n');
  }
  const rate = s.attempts ? s.correct / s.attempts : 0;
  return [
    `VsStudioTypeRace · Raccourcis ${s.ide}${s.context ? ` (${s.context})` : ''}`,
    `Réussis : ${s.correct} / ${s.attempts} (${sharePercent(rate)})`,
    `Temps moyen (réussis) : ${s.correct ? shareSeconds(s.averageCorrectMs) : '–'}`,
    shareDate(s.day),
  ].join('\n');
}

/** What the PNG shows: a heading, one big figure and a few small ones. */
export interface ShareCard {
  heading: string;
  title: string;
  main: { value: string; unit: string };
  figures: { value: string; label: string }[];
  verdict: string;
  /** Green verdict (a record), else ink. */
  good: boolean;
  date: string;
}

export function shareCard(s: ShareInput): ShareCard {
  if (s.kind === 'typing') {
    return {
      heading: `${s.family} · ${s.source}`,
      title: s.title,
      main: { value: String(Math.round(s.wpm)), unit: 'mots par minute' },
      figures: [
        { value: sharePercent(s.accuracy), label: 'précision' },
        { value: shareSeconds(s.durationMs), label: 'temps' },
      ],
      verdict: recordLine(s.record),
      good: s.record.kind !== 'slower',
      date: shareDate(s.day),
    };
  }
  const rate = s.attempts ? s.correct / s.attempts : 0;
  return {
    heading: `Raccourcis · ${s.ide}`,
    title: s.context ? s.context[0].toUpperCase() + s.context.slice(1) : 'Session de raccourcis',
    main: { value: `${s.correct}/${s.attempts}`, unit: 'raccourcis réussis' },
    figures: [
      { value: sharePercent(rate), label: 'taux' },
      { value: s.correct ? shareSeconds(s.averageCorrectMs) : '–', label: 'temps moyen' },
    ],
    verdict: s.attempts && s.correct === s.attempts ? 'Sans faute' : '',
    good: s.attempts > 0 && s.correct === s.attempts,
    date: shareDate(s.day),
  };
}
