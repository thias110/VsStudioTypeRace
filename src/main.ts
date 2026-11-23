import './ui/styles.css';
import { SNIPPET_LANGUAGES, COMMAND_MODULES } from './data/schema.ts';
import { renderTypingMode } from './modes/code-mode.ts';
import { renderShortcutMode } from './modes/shortcut-mode.ts';
import { renderTutorialMode } from './modes/tutorial-mode.ts';
import { renderStats } from './stats/stats-view.ts';
import { COMMAND_LABELS, SNIPPET_LABELS } from './ui/labels.ts';
import type { Cleanup } from './ui/dom.ts';

const app = document.getElementById('app') as HTMLElement;

const routes: Record<string, (root: HTMLElement) => Cleanup> = {
  code: (root) =>
    renderTypingMode(root, {
      title: 'Mode Code',
      intro: 'Tape l\'extrait exactement : casse, indentation et symboles compris.',
      sources: SNIPPET_LANGUAGES.map((l) => ({ value: l, label: SNIPPET_LABELS[l] })),
    }),
  commands: (root) =>
    renderTypingMode(root, {
      title: 'Commandes',
      intro: 'Git, bash (WSL Ubuntu) et PowerShell : tape la commande, chacune renvoie à sa documentation officielle.',
      sources: COMMAND_MODULES.map((m) => ({ value: m, label: COMMAND_LABELS[m] })),
    }),
  tutorials: renderTutorialMode,
  shortcuts: renderShortcutMode,
  stats: renderStats,
};

let cleanup: Cleanup | null = null;

function navigate(): void {
  const name = location.hash.replace(/^#\/?/, '') || 'code';
  const route = routes[name] ? name : 'code';
  cleanup?.();
  cleanup = routes[route](app);
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-route]')) {
    link.classList.toggle('active', link.dataset.route === route);
  }
}

window.addEventListener('hashchange', navigate);
navigate();
