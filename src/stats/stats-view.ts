// Statistics page: everything is recomputed from the saved sessions.
import { COMMAND_MODULES, IDES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { Shortcut, TypingItem } from '../data/schema.ts';
import { average } from '../engine/metrics.ts';
import { repository } from '../storage/repository.ts';
import type { SessionResult } from '../storage/repository.ts';
import { displayChar } from '../modes/code-mode.ts';
import { shortcutView } from '../modes/recognition-mode.ts';
import { append, clear, formatDate, formatPercent, formatSeconds, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, sourceLabel } from '../ui/labels.ts';
import {
  byLanguage,
  missedSymbols,
  mostMissedShortcuts,
  movingAverage,
  perShortcut,
  shortcutOverview,
  shortcutResults,
  shortcutSessionTimes,
  slowestShortcuts,
  typingOverview,
  typingResults,
} from './aggregate.ts';
import type { ShortcutRow } from './aggregate.ts';
import { lineChart } from './chart.ts';

const HISTORY_LIMIT = 30;

function card(label: string, value: string): HTMLElement {
  return h('div', { class: 'card' }, h('strong', {}, value), h('span', {}, label));
}

function section(title: string, ...content: (Node | null)[]): HTMLElement {
  const wrapped = content.map((c) => (c instanceof HTMLTableElement ? tableWrap(c) : c));
  return h('section', { class: 'section' }, h('h2', {}, title), ...wrapped);
}

function empty(text: string): HTMLElement {
  return h('p', { class: 'empty' }, text);
}

export function renderStats(root: HTMLElement): Cleanup {
  let cancelled = false;
  clear(root);
  append(root, h('header', { class: 'mode-header' }, h('h1', {}, 'Statistiques')), h('p', { class: 'note' }, 'Chargement…'));

  async function load(): Promise<void> {
    const repo = repository();
    const [sessions, shortcutLists, typingLists] = await Promise.all([
      repo.listSessions(),
      Promise.all(IDES.map((ide) => repo.listShortcuts(ide))),
      Promise.all([...SNIPPET_LANGUAGES, ...COMMAND_MODULES].map((s) => repo.listTypingItems(s))),
    ]);
    if (cancelled) return;
    const shortcuts = new Map<string, Shortcut>(shortcutLists.flat().map((s) => [s.id, s]));
    const items = new Map<string, TypingItem>(typingLists.flat().map((t) => [t.id, t]));
    render(sessions, shortcuts, items);
  }

  function shortcutTable(rows: ShortcutRow[], shortcuts: Map<string, Shortcut>, value: (r: ShortcutRow) => string, valueLabel: string): HTMLElement {
    return h(
      'table',
      {},
      h('tr', {}, h('th', {}, 'Action'), h('th', {}, 'Raccourci'), h('th', { class: 'num' }, valueLabel)),
      ...rows.map((r) => {
        const s = shortcuts.get(r.shortcutId);
        return h(
          'tr',
          {},
          h('td', {}, s ? `${s.action} (${IDE_LABELS[s.ide]})` : r.shortcutId),
          h('td', {}, s ? shortcutView(s) : ''),
          h('td', { class: 'num' }, value(r)),
        );
      }),
    );
  }

  function render(sessions: SessionResult[], shortcuts: Map<string, Shortcut>, items: Map<string, TypingItem>): void {
    const typing = typingResults(sessions);
    const sc = shortcutResults(sessions);
    const to = typingOverview(typing);
    const so = shortcutOverview(sc);
    const rows = perShortcut(sc);
    const symbols = missedSymbols(typing);
    const languages = byLanguage(typing);
    const wpms = typing.map((t) => t.wpm);
    const times = shortcutSessionTimes(sc);

    clear(root);
    if (sessions.length === 0) {
      append(
        root,
        h('header', { class: 'mode-header' }, h('h1', {}, 'Statistiques'), h('p', { class: 'intro' }, 'Aucune session enregistrée dans ce navigateur pour l\'instant.')),
        h(
          'div',
          { class: 'empty-state' },
          h('p', {}, 'Tes vitesses, ta précision et tes raccourcis ratés apparaîtront ici après ta première session.'),
          h(
            'div',
            { class: 'toolbar' },
            h('a', { class: 'button primary', href: '#/code' }, 'Taper un extrait'),
            h('a', { class: 'button', href: '#/shortcuts' }, 'S\'entraîner aux raccourcis'),
            h('a', { class: 'button', href: '#/tutorials' }, 'Suivre un tutoriel'),
          ),
        ),
      );
      return;
    }
    append(
      root,
      h('header', { class: 'mode-header' }, h('h1', {}, 'Statistiques'), h('p', { class: 'intro' }, `${sessions.length} sessions enregistrées dans ce navigateur.`)),
      h(
        'div',
        { class: 'two-cols' },
        section(
          'Frappe',
          h(
            'div',
            { class: 'cards' },
            card('extraits tapés', String(to.sessions)),
            card('mots/min, moyenne des 10 derniers', to.sessions ? String(Math.round(to.averageWpmRecent)) : '–'),
            card('meilleure vitesse (mots/min)', to.sessions ? String(Math.round(to.bestWpm)) : '–'),
            card('précision moyenne', to.sessions ? formatPercent(to.averageAccuracy) : '–'),
          ),
        ),
        section(
          'Raccourcis',
          h(
            'div',
            { class: 'cards' },
            card('raccourcis tentés', String(so.attempts)),
            card('taux de réussite', so.attempts ? formatPercent(so.successRate) : '–'),
            card('temps moyen par raccourci', so.averageCorrectMs ? formatSeconds(so.averageCorrectMs) : '–'),
          ),
        ),
      ),
      h(
        'div',
        { class: 'two-cols' },
        section(
          'Vitesse au fil des extraits',
          wpms.length
            ? h('div', { class: 'chart' }, lineChart([
                { values: wpms, color: 'var(--graphite)', label: 'chaque extrait', dots: true },
                { values: movingAverage(wpms, 5), color: 'var(--ink)', label: 'moyenne sur 5', width: 3 },
              ], (v) => String(Math.round(v))))
            : empty('Tape un extrait pour voir ta courbe.'),
        ),
        section(
          'Temps de réponse aux raccourcis',
          times.length
            ? h('div', { class: 'chart' }, lineChart([
                { values: times.map((t) => t / 1000), color: 'var(--ink)', label: 'secondes par raccourci', dots: true },
              ], (v) => `${v.toFixed(1)} s`))
            : empty('Fais une session de raccourcis pour voir ta courbe.'),
        ),
      ),
      h(
        'div',
        { class: 'two-cols' },
        section(
          'Symboles les plus ratés',
          symbols.length
            ? h('table', {},
                h('tr', {}, h('th', {}, 'Caractère'), h('th', { class: 'num' }, 'Fautes')),
                ...symbols.map((r) => h('tr', {}, h('td', {}, h('code', { class: 'sym' }, displayChar(r.key))), h('td', { class: 'num' }, String(r.count)))),
              )
            : empty('Aucune faute enregistrée.'),
        ),
        section(
          'Par langage',
          languages.length
            ? h('table', {},
                h('tr', {}, h('th', {}, 'Langage'), h('th', { class: 'num' }, 'Extraits'), h('th', { class: 'num' }, 'Mots/min moyen'), h('th', { class: 'num' }, 'Meilleur'), h('th', { class: 'num' }, 'Précision')),
                ...languages.map((l) => h('tr', {},
                  h('td', {}, sourceLabel(l.language)),
                  h('td', { class: 'num' }, String(l.sessions)),
                  h('td', { class: 'num' }, String(Math.round(l.averageWpm))),
                  h('td', { class: 'num' }, String(Math.round(l.bestWpm))),
                  h('td', { class: 'num' }, formatPercent(l.averageAccuracy)),
                )),
              )
            : empty('Pas encore de données.'),
        ),
      ),
      h(
        'div',
        { class: 'two-cols' },
        section(
          'Raccourcis les plus ratés',
          rows.some((r) => r.misses > 0)
            ? shortcutTable(mostMissedShortcuts(rows), shortcuts, (r) => `${r.misses} / ${r.attempts}`, 'Ratés')
            : empty('Aucun raté pour l\'instant.'),
        ),
        section(
          'Raccourcis les plus lents',
          rows.some((r) => r.averageCorrectMs > 0)
            ? shortcutTable(slowestShortcuts(rows), shortcuts, (r) => formatSeconds(r.averageCorrectMs), 'Temps moyen')
            : empty('Pas encore de données.'),
        ),
      ),
      section(
        `Historique (${Math.min(HISTORY_LIMIT, sessions.length)} dernières sessions)`,
        sessions.length
          ? h('table', {},
              h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Type'), h('th', {}, 'Détail'), h('th', { class: 'num' }, 'Résultat')),
              ...[...sessions].reverse().slice(0, HISTORY_LIMIT).map((s) => {
                if (s.kind === 'typing') {
                  return h('tr', {},
                    h('td', {}, formatDate(s.date)),
                    h('td', {}, sourceLabel(s.language)),
                    h('td', {}, items.get(s.itemId)?.title ?? s.itemId),
                    h('td', { class: 'num' }, `${Math.round(s.wpm)} mots/min, ${formatPercent(s.accuracy)}`),
                  );
                }
                const ok = s.attempts.filter((a) => a.correct);
                return h('tr', {},
                  h('td', {}, formatDate(s.date)),
                  h('td', {}, `Raccourcis ${IDE_LABELS[s.ide]}`),
                  h('td', {}, s.mode === 'real' ? 'frappe réelle' : s.mode === 'recognition' ? 'reconnaissance' : 'tutoriel'),
                  h('td', { class: 'num' }, `${ok.length} / ${s.attempts.length}, ${ok.length ? formatSeconds(average(ok.map((a) => a.timeMs))) : '–'}`),
                );
              }),
            )
          : empty('Aucune session : commence par le mode Code ou Raccourcis.'),
      ),
      h(
        'div',
        { class: 'toolbar section' },
        h('button', {
          type: 'button',
          onclick: async () => {
            if (!window.confirm('Effacer tout l\'historique de ce navigateur ? Cette action est définitive.')) return;
            await repository().clearSessions();
            void load();
          },
        }, 'Effacer l\'historique'),
      ),
    );
  }

  void load();
  return () => {
    cancelled = true;
  };
}
