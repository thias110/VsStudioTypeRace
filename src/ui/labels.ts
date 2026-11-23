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
