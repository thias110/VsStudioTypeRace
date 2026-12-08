// What the race screen shows, computed without the DOM (unit-tested): the start lights,
// the time left after the first arrival, the labels of the rooms and of the results.
import { COMMAND_LABELS, QUIZ_MODE_LABELS, SNIPPET_LABELS } from '../ui/labels.ts';
import { COUNTDOWN_MS, isQuizConfig, ordinal } from './protocol.ts';
import type { RaceConfig, RacerStatus, RoomConfig, RoomPhase } from './protocol.ts';

export interface Signal {
  /** Red lights on (0 to 3). */
  lights: number;
  go: boolean;
  text: string;
}

/** Start lights: one more red light each second, then all green at GO. */
export function startSignal(msLeft: number): Signal {
  if (msLeft <= 0) return { lights: 3, go: true, text: 'Partez !' };
  const seconds = Math.min(3, Math.ceil(msLeft / 1000));
  return { lights: Math.min(3, Math.max(1, 4 - seconds)), go: false, text: String(seconds) };
}

/** Whole seconds left before the start, for the screen reader (said once per second change). */
export function secondsLeft(msLeft: number): number {
  return Math.max(0, Math.min(Math.ceil(COUNTDOWN_MS / 1000), Math.ceil(msLeft / 1000)));
}

/** "Fin dans 32 s" once the first player has finished. */
export function graceText(deadlineAt: number | null, serverNow: number): string {
  if (deadlineAt === null) return '';
  return `Fin de la course dans ${Math.max(0, Math.ceil((deadlineAt - serverNow) / 1000))} s`;
}

/** Race clock: "0:07", "1:42". */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export const PHASE_LABELS: Record<RoomPhase, string> = {
  lobby: 'En attente',
  countdown: 'Départ imminent',
  racing: 'Course en cours',
  results: 'Résultats',
};

const QUIZ_PHASE_LABELS: Record<RoomPhase, string> = {
  lobby: 'En attente',
  countdown: 'Début imminent',
  racing: 'Quiz en cours',
  results: 'Résultats',
};

/** Phase of a room, worded for a race or a quiz. */
export function phaseLabel(phase: RoomPhase, config: RoomConfig): string {
  return (isQuizConfig(config) ? QUIZ_PHASE_LABELS : PHASE_LABELS)[phase];
}

const DIFFICULTY_LABELS: Record<RaceConfig['difficulty'], string> = { all: 'toutes longueurs', '1': 'courts', '2': 'moyens', '3': 'longs' };

/**
 * "Extraits PHP courts, style école" / "Commandes Git, toutes longueurs" /
 * "Quiz PHP, 10 questions, Blitz" (`quizName` gives the name of a quiz category).
 */
export function configLabel(c: RoomConfig, quizName: (category: string) => string = (id) => id): string {
  if (isQuizConfig(c)) return `Quiz ${quizName(c.category)}, ${c.count} questions${c.mode === 'marathon' ? ' (×2)' : ''}, ${QUIZ_MODE_LABELS[c.mode].name}`;
  return raceLabel(c);
}

function raceLabel(c: RaceConfig): string {
  const source = c.source === 'all' ? (c.family === 'code' ? 'tous langages' : 'tous modules') : ((SNIPPET_LABELS as Record<string, string>)[c.source] ?? (COMMAND_LABELS as Record<string, string>)[c.source] ?? c.source);
  const what = c.family === 'code' ? 'Extraits' : 'Commandes';
  return `${what} ${source}, ${DIFFICULTY_LABELS[c.difficulty]}${c.family === 'code' && c.schoolOnly ? ', style école' : ''}`;
}

/** Place of a racer on the results: "1er", or why they have none. */
export function placeLabel(rank: number | null, status: RacerStatus): string {
  if (rank !== null) return ordinal(rank);
  if (status === 'left') return 'parti';
  if (status === 'dnf') return 'non classé';
  return '–';
}

/** Verdict of the results for the player. */
export function resultVerdict(rank: number | null, players: number, status: RacerStatus | null): string {
  if (status === null) return 'Course terminée.';
  if (rank === 1) return `Victoire ! Tu termines 1er sur ${players}.`;
  if (rank !== null) return `Tu termines ${ordinal(rank)} sur ${players}.`;
  return status === 'left' ? 'Tu as quitté la course.' : 'Pas classé : le temps était écoulé.';
}
