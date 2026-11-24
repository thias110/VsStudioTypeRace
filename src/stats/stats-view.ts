// Statistics page: everything is recomputed from the saved sessions.
import { COMMAND_MODULES, IDES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { Shortcut, TypingItem } from '../data/schema.ts';
import { average } from '../engine/metrics.ts';
import { backupFileName, parseBackup } from '../storage/backup.ts';
import type { ImportMode, SessionBackup } from '../storage/backup.ts';
import { repository } from '../storage/repository.ts';
import type { SessionResult } from '../storage/repository.ts';
import { displayChar } from '../modes/code-mode.ts';
import { shortcutView } from '../modes/recognition-mode.ts';
import { append, clear, formatDate, formatPercent, formatSeconds, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, sourceLabel } from '../ui/labels.ts';
import {
  bestRuns,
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

  /** `notice`: message shown in the backup section after the page is redrawn (import done). */
  async function load(notice = ''): Promise<void> {
    const repo = repository();
    const [sessions, shortcutLists, typingLists] = await Promise.all([
      repo.listSessions(),
      Promise.all(IDES.map((ide) => repo.listShortcuts(ide))),
      Promise.all([...SNIPPET_LANGUAGES, ...COMMAND_MODULES].map((s) => repo.listTypingItems(s))),
    ]);
    if (cancelled) return;
    const shortcuts = new Map<string, Shortcut>(shortcutLists.flat().map((s) => [s.id, s]));
    const items = new Map<string, TypingItem>(typingLists.flat().map((t) => [t.id, t]));
    render(sessions, shortcuts, items, notice);
  }

  /** Export / import of the history as a JSON file (a backup, or a move to another browser). */
  function backupSection(hasSessions: boolean, notice: string): HTMLElement {
    const message = h('div', { class: 'backup-message', role: 'status', 'aria-live': 'polite' });
    const pending = h('div', { class: 'backup-pending', hidden: true });
    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });

    function say(text: string, tone: 'ok' | 'error' | '' = ''): void {
      message.className = `backup-message ${tone}`;
      message.textContent = text;
    }

    async function exportFile(): Promise<void> {
      const backup = await repository().exportSessions();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: backupFileName(new Date()) });
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      say(`${backup.sessions.length} sessions exportées dans ${backupFileName(new Date())}.`, 'ok');
    }

    async function apply(backup: SessionBackup, mode: ImportMode): Promise<void> {
      if (mode === 'replace' && !window.confirm(`Remplacer tout l'historique de ce navigateur par les ${backup.sessions.length} sessions du fichier ? Les sessions actuelles seront perdues.`)) return;
      const r = await repository().importSessions(backup, mode);
      pending.hidden = true;
      if (!r.ok) {
        say(r.error, 'error');
        return;
      }
      const dup = r.duplicates ? `, ${r.duplicates} déjà présente${r.duplicates > 1 ? 's' : ''} ignorée${r.duplicates > 1 ? 's' : ''}` : '';
      await load(`Import terminé : ${r.added} session${r.added > 1 ? 's' : ''} ajoutée${r.added > 1 ? 's' : ''}${dup}. ${r.total} sessions au total.`);
    }

    async function readFile(file: File): Promise<void> {
      let text: string;
      try {
        text = await file.text();
      } catch {
        say('Lecture du fichier impossible.', 'error');
        return;
      }
      const parsed = parseBackup(text);
      if (!parsed.ok) {
        pending.hidden = true;
        say(parsed.error, 'error');
        return;
      }
      const { backup } = parsed;
      const when = backup.exportedAt && !Number.isNaN(Date.parse(backup.exportedAt)) ? `, exporté le ${formatDate(backup.exportedAt)}` : '';
      say('');
      clear(pending);
      append(
        pending,
        h('p', {}, `Fichier valide : ${backup.sessions.length} session${backup.sessions.length > 1 ? 's' : ''}${when}. Que faire ?`),
        h(
          'div',
          { class: 'toolbar' },
          h('button', { type: 'button', class: 'primary', onclick: () => void apply(backup, 'merge') }, 'Fusionner avec l\'historique'),
          hasSessions ? h('button', { type: 'button', onclick: () => void apply(backup, 'replace') }, 'Remplacer l\'historique') : null,
          h('button', { type: 'button', onclick: () => { pending.hidden = true; say('Import annulé.'); } }, 'Annuler'),
        ),
      );
      pending.hidden = false;
    }

    if (notice) say(notice, 'ok');

    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) void readFile(file);
    });

    return section(
      'Sauvegarde',
      h('p', { class: 'note' }, 'Exporte ton historique dans un fichier JSON pour le garder ou le reprendre dans un autre navigateur.'),
      h(
        'div',
        { class: 'toolbar' },
        h('button', { type: 'button', disabled: !hasSessions, onclick: () => void exportFile() }, 'Exporter (JSON)'),
        h('button', { type: 'button', onclick: () => fileInput.click() }, 'Importer un fichier…'),
        fileInput,
      ),
      pending,
      message,
    );
  }

  /** Link that replays a session, or null when its content no longer exists. */
  function replayLink(s: SessionResult, items: Map<string, TypingItem>, shortcuts: Map<string, Shortcut>): HTMLElement | null {
    if (s.kind === 'typing') {
      if (!items.has(s.itemId)) return null;
      const route = (SNIPPET_LANGUAGES as readonly string[]).includes(s.language) ? 'code' : (COMMAND_MODULES as readonly string[]).includes(s.language) ? 'commands' : null;
      if (!route) return null;
      const title = items.get(s.itemId)!.title;
      return h('a', { href: `#/${route}?source=${encodeURIComponent(s.language)}&item=${encodeURIComponent(s.itemId)}`, 'aria-label': `Rejouer : ${title}` }, 'Rejouer');
    }
    if (s.tutorialId) {
      return h('a', { href: `#/tutorials?ide=${s.ide}&lesson=${encodeURIComponent(s.tutorialId)}` }, 'Revoir la leçon');
    }
    if (s.mode === 'mixed' || !s.attempts.some((a) => shortcuts.has(a.shortcutId))) return null;
    return h('a', { href: `#/shortcuts?replay=${encodeURIComponent(s.id)}`, 'aria-label': `Rejouer cette session de raccourcis ${IDE_LABELS[s.ide]}` }, 'Rejouer');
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

  function render(sessions: SessionResult[], shortcuts: Map<string, Shortcut>, items: Map<string, TypingItem>, notice: string): void {
    const typing = typingResults(sessions);
    const sc = shortcutResults(sessions);
    const to = typingOverview(typing);
    const so = shortcutOverview(sc);
    const rows = perShortcut(sc);
    const symbols = missedSymbols(typing);
    const languages = byLanguage(typing);
    const wpms = typing.map((t) => t.wpm);
    const times = shortcutSessionTimes(sc);
    const records = bestRuns(typing);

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
        backupSection(false, notice),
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
      records.length
        ? section(
            'Tes records',
            h('table', {},
              h('tr', {}, h('th', {}, 'Extrait'), h('th', {}, 'Langage'), h('th', { class: 'num' }, 'Mots/min'), h('th', { class: 'num' }, 'Temps'), h('th', {}, h('span', { class: 'visually-hidden' }, 'Action'))),
              ...records.map((r) => h('tr', {},
                h('td', {}, items.get(r.itemId)?.title ?? r.itemId),
                h('td', {}, sourceLabel(r.language)),
                h('td', { class: 'num' }, String(Math.round(r.wpm))),
                h('td', { class: 'num' }, formatSeconds(r.durationMs)),
                h('td', { class: 'replay' }, replayLink(r, items, shortcuts)),
              )),
            ),
          )
        : null,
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
              h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Type'), h('th', {}, 'Détail'), h('th', { class: 'num' }, 'Résultat'), h('th', {}, h('span', { class: 'visually-hidden' }, 'Action'))),
              ...[...sessions].reverse().slice(0, HISTORY_LIMIT).map((s) => {
                if (s.kind === 'typing') {
                  return h('tr', {},
                    h('td', {}, formatDate(s.date)),
                    h('td', {}, sourceLabel(s.language)),
                    h('td', {}, items.get(s.itemId)?.title ?? s.itemId),
                    h('td', { class: 'num' }, `${Math.round(s.wpm)} mots/min, ${formatPercent(s.accuracy)}`),
                    h('td', { class: 'replay' }, replayLink(s, items, shortcuts)),
                  );
                }
                const ok = s.attempts.filter((a) => a.correct);
                return h('tr', {},
                  h('td', {}, formatDate(s.date)),
                  h('td', {}, `Raccourcis ${IDE_LABELS[s.ide]}`),
                  h('td', {}, s.mode === 'real' ? 'frappe réelle' : s.mode === 'recognition' ? 'reconnaissance' : s.review === 'srs' ? 'révision du jour' : s.dailyKey ? 'défi du jour' : s.tutorialId ? 'tutoriel' : 'tutoriel, révision des erreurs'),
                  h('td', { class: 'num' }, `${ok.length} / ${s.attempts.length}, ${ok.length ? formatSeconds(average(ok.map((a) => a.timeMs))) : '–'}`),
                  h('td', { class: 'replay' }, replayLink(s, items, shortcuts)),
                );
              }),
            )
          : empty('Aucune session : commence par le mode Code ou Raccourcis.'),
      ),
      backupSection(true, notice),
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
