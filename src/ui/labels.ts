import type { CommandModule, Ide, QuizGroup, SnippetLanguage } from '../data/schema.ts';
import type { JokerId, QuizModeId } from '../engine/quiz.ts';

export const SNIPPET_LABELS: Record<SnippetLanguage, string> = {
  php: 'PHP',
  sql: 'SQL (MariaDB)',
  dockerfile: 'Dockerfile',
  yaml: 'YAML (Compose / Traefik)',
  'html-css': 'HTML / CSS',
  csharp: 'C#',
  python: 'Python',
  javascript: 'JavaScript',
};

export const COMMAND_LABELS: Record<CommandModule, string> = {
  git: 'Git',
  bash: 'Bash (WSL Ubuntu)',
  powershell: 'PowerShell',
};

/** Shown on a result screen when the session could not be stored (full or blocked localStorage). */
export const SAVE_FAILED_MESSAGE = 'Sauvegarde impossible : stockage plein ou bloqué';

export const IDE_LABELS: Record<Ide, string> = {
  vscode: 'VS Code',
  visualstudio: 'Visual Studio',
};

export function sourceLabel(source: string): string {
  return (
    (SNIPPET_LABELS as Record<string, string>)[source] ??
    (COMMAND_LABELS as Record<string, string>)[source] ??
    source
  );
}

/** Quiz modes: name and one-line rule. */
export const QUIZ_MODE_LABELS: Record<QuizModeId, { name: string; rule: string }> = {
  classic: { name: 'Classique', rule: '15 s par question' },
  blitz: { name: 'Blitz', rule: '7 s par question, plus gros bonus de vitesse' },
  sudden: { name: 'Mort subite', rule: 'Une faute (ou pas de réponse) et c\'est fini' },
  marathon: { name: 'Marathon', rule: '25 s par question, deux fois plus de questions' },
};

export const QUIZ_GROUP_LABELS: Record<QuizGroup, string> = {
  langage: 'Langages et outils',
  cfpt: 'Modules de cours CFPT',
};

/** Jokers: button label and what it does (once per game each). */
export const JOKER_LABELS: Record<JokerId, { name: string; help: string }> = {
  fifty: { name: '50/50', help: 'Retire deux mauvaises réponses (choix multiple seulement)' },
  hint: { name: 'Indice', help: 'Retire une mauvaise réponse, ou montre la première lettre d\'une réponse à taper' },
  x2: { name: 'Points ×2', help: 'Double les points de cette question si tu trouves' },
  freeze: { name: '+5 s', help: 'Ajoute cinq secondes à cette question' },
};
