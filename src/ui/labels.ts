import type { CommandModule, Ide, SnippetLanguage } from '../data/schema.ts';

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
