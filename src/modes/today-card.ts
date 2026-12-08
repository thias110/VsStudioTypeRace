// "Aujourd'hui" card, at the top of the Code page: goal of the day, streak of days and the
// challenge of the day (1 snippet, 1 command, 5 shortcuts). Sober on purpose: no reproach
// when a streak ends, only what is done and what is left.
import { COMMAND_MODULES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { TypingItem } from '../data/schema.ts';
import { localDayKey } from '../engine/day.ts';
import {
  DAILY_SHORTCUTS,
  GOAL_BOUNDS,
  challengeStatus,
  clampGoalValue,
  dailyProgress,
  pickDailyCommand,
  pickDailyShortcuts,
  pickDailySnippet,
  resolveGoal,
  streak,
} from '../engine/daily.ts';
import type { DailyGoal } from '../engine/daily.ts';
import { repository } from '../storage/repository.ts';
import { append, clear, h } from '../ui/dom.ts';
import { IDE_LABELS, sourceLabel } from '../ui/labels.ts';

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

function longDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
}

function stateBadge(done: boolean): HTMLElement {
  return done ? h('span', { class: 'badge ok' }, 'Fait') : h('span', { class: 'badge' }, 'À faire');
}

/** The card; it fills itself once the history and the catalogue are loaded. */
export function renderTodayCard(): HTMLElement {
  const card = h('section', { class: 'today', 'aria-labelledby': 'today-title' });
  void fill(card);
  return card;
}

async function fill(card: HTMLElement, notice = ''): Promise<void> {
  const repo = repository();
  const prefs = repo.getPreferences();
  const ide = prefs.shortcuts?.ide ?? 'vscode';
  const [sessions, snippetLists, commandLists, shortcuts] = await Promise.all([
    repo.listSessions(),
    Promise.all(SNIPPET_LANGUAGES.map((l) => repo.listTypingItems(l))),
    Promise.all(COMMAND_MODULES.map((m) => repo.listTypingItems(m))),
    repo.listShortcuts(ide),
  ]);
  const today = localDayKey(new Date());
  const goal = resolveGoal(prefs.daily);
  const progress = dailyProgress(sessions, today, goal);
  const run = streak(sessions, today);
  const snippet = pickDailySnippet(today, snippetLists.flat());
  const command = pickDailyCommand(today, commandLists.flat());
  const keys = pickDailyShortcuts(today, shortcuts, ide);
  const status = challengeStatus(today, { snippetId: snippet?.id ?? null, commandId: command?.id ?? null, shortcutIds: keys.map((k) => k.id) }, sessions);

  const link = (route: string, item: TypingItem) => `#/${route}?source=${encodeURIComponent(item.language)}&item=${encodeURIComponent(item.id)}&daily=1`;

  const streakText = run.current === 0
    ? 'Pas de série en cours : une session aujourd\'hui en lance une.'
    : run.activeToday
      ? `${plural(run.current, 'jour', 'jours')} de suite avec au moins une session.`
      : `${plural(run.current, 'jour', 'jours')} de suite jusqu'à hier : une session aujourd'hui la prolonge.`;

  clear(card);
  append(
    card,
    h('h2', { id: 'today-title' }, 'Aujourd\'hui', h('span', { class: 'today-date' }, longDate(today))),
    h(
      'div',
      { class: 'today-grid' },
      h(
        'div',
        { class: 'today-goal' },
        h('h3', {}, 'Objectif du jour'),
        h('p', {}, `${progress.snippets} / ${plural(goal.snippets, 'extrait', 'extraits')} ou ${progress.shortcuts} / ${plural(goal.shortcuts, 'raccourci', 'raccourcis')}`),
        h('div', {
          class: 'meter',
          role: 'progressbar',
          'aria-label': 'Avancement de l\'objectif du jour',
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': Math.round(progress.ratio * 100),
        }, h('span', { style: `width:${progress.ratio * 100}%` })),
        h('p', { class: 'note' }, progress.reached ? 'Objectif atteint.' : `${Math.round(progress.ratio * 100)} % de l'objectif le plus avancé.`),
      ),
      h(
        'div',
        { class: 'today-streak' },
        h('h3', {}, 'Série'),
        h('p', { class: 'streak-figure' }, h('strong', {}, String(run.current)), h('span', {}, run.current > 1 ? 'jours' : 'jour')),
        h('p', { class: 'note' }, streakText, run.best > run.current ? ` Meilleure série : ${plural(run.best, 'jour', 'jours')}.` : ''),
      ),
      h(
        'div',
        { class: 'today-challenge' },
        h('h3', {}, 'Défi du jour', status.done ? h('span', { class: 'badge ok' }, 'Terminé') : null),
        h(
          'ul',
          {},
          snippet
            ? h('li', {}, stateBadge(status.snippet), h('a', { href: link('code', snippet) }, `Extrait : ${snippet.title}`), h('span', { class: 'note' }, ` (${sourceLabel(snippet.language)})`))
            : null,
          command
            ? h('li', {}, stateBadge(status.command), h('a', { href: link('commands', command) }, `Commande : ${command.title}`), h('span', { class: 'note' }, ` (${sourceLabel(command.language)})`))
            : null,
          keys.length
            ? h('li', {}, stateBadge(status.shortcuts), h('a', { href: '#/shortcuts?daily=1' }, `${plural(keys.length, 'raccourci', 'raccourcis')} ${IDE_LABELS[ide]}`))
            : null,
        ),
        h('p', { class: 'note' }, `Le même pour toute la journée (date locale), ${DAILY_SHORTCUTS} raccourcis de l'éditeur choisi dans Raccourcis.`),
      ),
    ),
    goalSettings(goal, notice, () => void fill(card, 'Objectif enregistré.')),
  );
}

/** "Régler l'objectif": two bounded number fields, saved in the preferences. */
function goalSettings(goal: DailyGoal, notice: string, onSaved: () => void): HTMLElement {
  const field = (key: keyof DailyGoal, label: string) => {
    const [min, max] = GOAL_BOUNDS[key];
    const input = h('input', { type: 'number', class: 'form-control search goal-input', min, max, step: 1, value: goal[key], id: `goal-${key}` });
    return { input, row: h('label', { class: 'goal-field', for: `goal-${key}` }, h('span', {}, `${label} (${min} à ${max})`), input) };
  };
  const snippets = field('snippets', 'Extraits par jour');
  const shortcuts = field('shortcuts', 'Raccourcis par jour');
  const message = h('span', { class: 'note', role: 'status' }, notice);
  return h(
    'details',
    { class: 'goal-settings', open: notice !== '' },
    h('summary', {}, 'Régler l\'objectif'),
    h(
      'form',
      {
        class: 'toolbar',
        onsubmit: (e: Event) => {
          e.preventDefault();
          const next: DailyGoal = {
            snippets: clampGoalValue('snippets', snippets.input.valueAsNumber),
            shortcuts: clampGoalValue('shortcuts', shortcuts.input.valueAsNumber),
          };
          repository().setPreferences({ daily: next });
          onSaved();
        },
      },
      snippets.row,
      shortcuts.row,
      h('button', { class: 'btn btn-outline-ink', type: 'submit' }, 'Enregistrer'),
      message,
    ),
  );
}
