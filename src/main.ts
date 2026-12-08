import '@fontsource-variable/archivo/wdth.css';
// Bootstrap (CSS only, bundled by Vite: no CDN) first, so that our styles come after it.
import 'bootstrap/dist/css/bootstrap.min.css';
import './ui/styles.css';
import { SNIPPET_LANGUAGES, COMMAND_MODULES } from './data/schema.ts';
import { renderTypingMode } from './modes/code-mode.ts';
import { renderExamMode } from './modes/exam-mode.ts';
import { renderMultiMode } from './modes/multi-mode.ts';
import { renderQuizMode } from './modes/quiz-mode.ts';
import { renderShortcutMode } from './modes/shortcut-mode.ts';
import { renderTodayCard } from './modes/today-card.ts';
import { renderTutorialMode } from './modes/tutorial-mode.ts';
import { renderStats } from './stats/stats-view.ts';
import { onboardingBanner } from './ui/onboarding.ts';
import { COMMAND_LABELS, SNIPPET_LABELS } from './ui/labels.ts';
import type { Cleanup } from './ui/dom.ts';
import { repository } from './storage/repository.ts';
import type { Theme } from './storage/repository.ts';

const app = document.getElementById('app') as HTMLElement;

/** `params`: the query part of the hash (#/code?source=php&item=…), used to replay an item. */
const routes: Record<string, (root: HTMLElement, params: URLSearchParams) => Cleanup> = {
  code: (root, params) =>
    renderTypingMode(root, {
      title: 'Mode Code',
      intro: 'Tape l\'extrait exactement : casse, indentation et symboles compris.',
      sources: SNIPPET_LANGUAGES.map((l) => ({ value: l, label: SNIPPET_LABELS[l] })),
      prefsKey: 'code',
      params,
      top: renderTodayCard,
    }),
  commands: (root, params) =>
    renderTypingMode(root, {
      title: 'Commandes',
      intro: 'Git, bash (WSL Ubuntu) et PowerShell : tape la commande, chacune renvoie à sa documentation officielle.',
      sources: COMMAND_MODULES.map((m) => ({ value: m, label: COMMAND_LABELS[m] })),
      prefsKey: 'commands',
      params,
      spacedRepetition: true,
    }),
  tutorials: renderTutorialMode,
  shortcuts: renderShortcutMode,
  exam: renderExamMode,
  quiz: renderQuizMode,
  multi: renderMultiMode,
  stats: renderStats,
};

let cleanup: Cleanup | null = null;

function navigate(): void {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const name = path || 'code';
  const route = routes[name] ? name : 'code';
  // The parameters are used once: a reload then shows the screen with its saved filters.
  if (query) history.replaceState(null, '', `#/${route}`);
  cleanup?.();
  cleanup = routes[route](app, new URLSearchParams(query));
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-route]')) {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

// Small screens: the links fold behind the "Menu" button (Bootstrap's collapse classes,
// toggled here without Bootstrap's JavaScript). A chosen page, or Escape, folds them again.
const navToggle = document.getElementById('nav-toggle') as HTMLButtonElement;
const navLinks = document.getElementById('nav-links') as HTMLElement;

function setMenu(open: boolean): void {
  navLinks.classList.toggle('show', open);
  navToggle.setAttribute('aria-expanded', String(open));
}

navToggle.addEventListener('click', () => setMenu(!navLinks.classList.contains('show')));
navLinks.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('a')) setMenu(false);
});
navLinks.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && navLinks.classList.contains('show')) {
    setMenu(false);
    navToggle.focus();
  }
});

// Skip link: the hash is used for routing, so focus the content instead of following "#app".
document.getElementById('skip-link')?.addEventListener('click', (e) => {
  e.preventDefault();
  app.focus();
});

// ----- theme: dark by default, the choice is kept by the repository -----
const themeToggle = document.getElementById('theme-toggle') as HTMLButtonElement;

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  // Bootstrap's own light/dark switch, kept in step with ours.
  document.documentElement.dataset.bsTheme = theme;
  // The button names the mode it switches to.
  themeToggle.textContent = theme === 'dark' ? 'Mode clair' : 'Mode sombre';
  themeToggle.title = theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre';
}

applyTheme(repository().getTheme());
themeToggle.addEventListener('click', () => {
  const next: Theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  repository().setTheme(next);
  applyTheme(next);
});

// First visit: a short guide above the page, closed for good with one button.
const banner = onboardingBanner(() => app.focus());
if (banner) app.before(banner);

window.addEventListener('hashchange', navigate);
navigate();
