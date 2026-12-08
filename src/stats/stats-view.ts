// Statistics page: everything is recomputed from the saved sessions.
import { CATEGORIES, COMMAND_MODULES, IDES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { Ide, Shortcut, Tutorial, TypingItem } from '../data/schema.ts';
import { localDayKey } from '../engine/day.ts';
import { average } from '../engine/metrics.ts';
import type { SrsState } from '../engine/srs.ts';
import { lessonStatus } from '../engine/tutorial.ts';
import { backupFileName, parseBackup } from '../storage/backup.ts';
import type { ImportMode, SessionBackup } from '../storage/backup.ts';
import { repository } from '../storage/repository.ts';
import type { SessionResult, ShortcutSessionResult, TypingSessionResult } from '../storage/repository.ts';
import { displayChar } from '../modes/code-mode.ts';
import { shortcutView } from '../modes/recognition-mode.ts';
import { segmented } from '../modes/shortcut-mode.ts';
import { append, clear, dataTable, formatDate, formatPercent, formatSeconds, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, sourceLabel } from '../ui/labels.ts';
import {
  DEFAULT_STATS_FILTER,
  bestRuns,
  byLanguage,
  familyResults,
  filterSessions,
  hasTypingLog,
  isExamSession,
  isMultiSession,
  multiLabel,
  masteryByCategory,
  missedSymbols,
  mostMissedShortcuts,
  movingAveragePoints,
  perShortcut,
  sanitizeStatsFilter,
  scopeSources,
  shortcutOverview,
  shortcutResults,
  shortcutTimePoints,
  slowTransitions,
  slowestShortcuts,
  typingOverview,
  typingPoints,
  typingResults,
} from './aggregate.ts';
import type { ShortcutRow, StatsFilter, StatsPeriod, StatsScope, TypingFamily } from './aggregate.ts';
import { timeChart } from './chart.ts';
import type { Series } from './chart.ts';

const HISTORY_LIMIT = 30;

function card(label: string, value: string): HTMLElement {
  return h('div', { class: 'card' }, h('strong', {}, value), h('span', {}, label));
}

function section(title: string, ...content: (Node | null)[]): HTMLElement {
  const wrapped = content.map((c) => (c instanceof HTMLTableElement ? tableWrap(c) : c));
  return h('section', { class: 'section' }, h('h2', {}, title), ...wrapped);
}

/** How a character of a transition is read out (the visible ␣ and ↵ are not words). */
function charName(ch: string): string {
  if (ch === ' ') return 'espace';
  if (ch === '\n') return 'retour à la ligne';
  return ch;
}

function empty(text: string): HTMLElement {
  return h('p', { class: 'empty' }, text);
}

interface StatsData {
  sessions: SessionResult[];
  shortcuts: Map<string, Shortcut>;
  items: Map<string, TypingItem>;
  shortcutsByIde: Map<Ide, Shortcut[]>;
  tutorialsByIde: Map<Ide, Tutorial[]>;
  srs: SrsState;
}

const FAMILY_LABELS: Record<TypingFamily, string> = { code: 'Code', commands: 'Commandes' };
/** Code in ink, command lines in the second chart colour (contrast checked in tests/contrast.test.ts). */
const FAMILY_COLORS: Record<TypingFamily, string> = { code: 'var(--ink)', commands: 'var(--chart-2)' };

export function renderStats(root: HTMLElement): Cleanup {
  let cancelled = false;
  let filter: StatsFilter = sanitizeStatsFilter(repository().getPreferences().stats);
  let data: StatsData | null = null;
  clear(root);
  append(root, h('header', { class: 'mode-header' }, h('h1', {}, 'Statistiques')), h('p', { class: 'note' }, 'Chargement…'));

  /** `notice`: message shown in the backup section after the page is redrawn (import done). */
  async function load(notice = ''): Promise<void> {
    const repo = repository();
    const [sessions, shortcutLists, typingLists, tutorialLists, srs] = await Promise.all([
      repo.listSessions(),
      Promise.all(IDES.map((ide) => repo.listShortcuts(ide))),
      Promise.all([...SNIPPET_LANGUAGES, ...COMMAND_MODULES].map((s) => repo.listTypingItems(s))),
      Promise.all(IDES.map((ide) => repo.listTutorials(ide))),
      repo.getSrs(),
    ]);
    if (cancelled) return;
    render(
      {
        sessions,
        shortcuts: new Map<string, Shortcut>(shortcutLists.flat().map((s) => [s.id, s])),
        items: new Map<string, TypingItem>(typingLists.flat().map((t) => [t.id, t])),
        shortcutsByIde: new Map(IDES.map((ide, i) => [ide, shortcutLists[i]])),
        tutorialsByIde: new Map(IDES.map((ide, i) => [ide, tutorialLists[i]])),
        srs,
      },
      notice,
    );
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
      const quiz = r.quizAdded ? ` ${r.quizAdded} résultat${r.quizAdded > 1 ? 's' : ''} de quiz ajouté${r.quizAdded > 1 ? 's' : ''}.` : '';
      await load(`Import terminé : ${r.added} session${r.added > 1 ? 's' : ''} ajoutée${r.added > 1 ? 's' : ''}${dup}. ${r.total} sessions au total.${quiz}`);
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
          h('button', { type: 'button', class: 'btn btn-ink', onclick: () => void apply(backup, 'merge') }, 'Fusionner avec l\'historique'),
          hasSessions ? h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => void apply(backup, 'replace') }, 'Remplacer l\'historique') : null,
          h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => { pending.hidden = true; say('Import annulé.'); } }, 'Annuler'),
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
        h('button', { class: 'btn btn-outline-ink', type: 'button', disabled: !hasSessions, onclick: () => void exportFile() }, 'Exporter (JSON)'),
        h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => fileInput.click() }, 'Importer un fichier…'),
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
    return dataTable(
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

  function filterBar(sessions: SessionResult[]): HTMLElement {
    const sourceOptions = scopeSources(filter.scope);
    const label = (v: string) => (filter.scope === 'shortcuts' ? IDE_LABELS[v as Ide] : sourceLabel(v));
    const shown = filterSessions(sessions, filter, localDayKey(new Date())).length;
    return h(
      'div',
      { class: 'stats-filters', role: 'group', 'aria-label': 'Filtres des statistiques' },
      h(
        'div',
        { class: 'toolbar' },
        segmented<StatsScope>([['all', 'Tout'], ['code', 'Code'], ['commands', 'Commandes'], ['shortcuts', 'Raccourcis']], filter.scope, (v) => setFilter({ scope: v, source: 'all' })),
        sourceOptions.length
          ? h(
              'select',
              { class: 'form-select w-auto', 'aria-label': filter.scope === 'shortcuts' ? 'Éditeur' : filter.scope === 'code' ? 'Langage' : 'Module', onchange: (e: Event) => setFilter({ source: (e.target as HTMLSelectElement).value }) },
              h('option', { value: 'all' }, filter.scope === 'shortcuts' ? 'Les deux éditeurs' : filter.scope === 'code' ? 'Tous les langages' : 'Tous les modules'),
              ...sourceOptions.map((v) => h('option', { value: v, selected: v === filter.source }, label(v))),
            )
          : null,
        segmented<StatsPeriod>([['7', '7 jours'], ['30', '30 jours'], ['all', 'Tout l\'historique']], filter.period, (v) => setFilter({ period: v })),
      ),
      sessions.some(isExamSession)
        ? h(
            'label',
            { class: 'check' },
            h('input', { type: 'checkbox', checked: filter.exams, onchange: (e: Event) => setFilter({ exams: (e.target as HTMLInputElement).checked }) }),
            ' Inclure les examens (exclus par défaut pour ne pas fausser les moyennes et les records)',
          )
        : null,
      sessions.some(isMultiSession)
        ? h(
            'label',
            { class: 'check' },
            h('input', { type: 'checkbox', checked: filter.multi, onchange: (e: Event) => setFilter({ multi: (e.target as HTMLInputElement).checked }) }),
            ' Inclure les courses multijoueur (exclues par défaut pour ne pas fausser les moyennes et les records)',
          )
        : null,
      h('p', { class: 'note', 'aria-live': 'polite' }, `${shown} session${shown > 1 ? 's' : ''} sur ${sessions.length} pour ces filtres.`),
    );
  }

  function setFilter(patch: Partial<StatsFilter>): void {
    filter = sanitizeStatsFilter({ ...filter, ...patch });
    repository().setPreferences({ stats: filter });
    if (data) render(data, '');
    // Keep the keyboard where it was: the control of the same kind in the new filter bar.
    root.querySelector<HTMLElement>('.stats-filters [aria-pressed="true"], .stats-filters select')?.focus({ preventScroll: true });
  }

  function typingCards(rs: TypingSessionResult[], title: string, unit: string): HTMLElement {
    const o = typingOverview(rs);
    return section(
      title,
      h(
        'div',
        { class: 'cards' },
        card(unit, String(o.sessions)),
        card('mots/min, moyenne des 10 derniers', o.sessions ? String(Math.round(o.averageWpmRecent)) : '–'),
        card('meilleure vitesse (mots/min)', o.sessions ? String(Math.round(o.bestWpm)) : '–'),
        card('précision moyenne', o.sessions ? formatPercent(o.averageAccuracy) : '–'),
      ),
    );
  }

  /** WPM and accuracy charts side by side; snippets and command lines are separate curves. */
  function typingCharts(typing: TypingSessionResult[], items: Map<string, TypingItem>): HTMLElement | null {
    const families = (['code', 'commands'] as TypingFamily[]).filter((f) => (filter.scope === 'all' || filter.scope === f) && familyResults(typing, f).length > 0);
    if (families.length === 0) return null;
    const title = (r: TypingSessionResult) => `${items.get(r.itemId)?.title ?? r.itemId} (${sourceLabel(r.language)})`;
    const speed: Series[] = [];
    const accuracy: Series[] = [];
    for (const f of families) {
      const rs = familyResults(typing, f);
      const color = FAMILY_COLORS[f];
      speed.push({ points: typingPoints(rs, 'wpm', title), color, label: FAMILY_LABELS[f], dots: true, width: families.length > 1 ? 2 : 1.5 });
      accuracy.push({ points: typingPoints(rs, 'accuracy', title), color, label: FAMILY_LABELS[f], dots: true, width: families.length > 1 ? 2 : 1.5 });
    }
    if (families.length === 1) {
      speed.push({ points: movingAveragePoints(speed[0].points, 5), color: 'var(--ink)', label: 'moyenne sur 5', width: 3, trend: true });
    }
    const lowest = Math.min(...accuracy.flatMap((s) => s.points.map((p) => p.v)));
    const accMin = Math.max(0, Math.min(90, Math.floor((lowest - 2) / 10) * 10));
    return h(
      'div',
      { class: 'two-cols' },
      section('Vitesse (mots/min)', timeChart(speed, { title: 'Vitesse en mots par minute au fil du temps', formatY: (v) => String(Math.round(v)), formatValue: (v) => `${Math.round(v)} mots/min` })),
      section('Précision', timeChart(accuracy, { title: 'Précision au fil du temps', formatY: (v) => `${Math.round(v)} %`, formatValue: (v) => `${v.toFixed(1)} %`, yMin: accMin, yMax: 100 })),
    );
  }

  /** Slowest transitions between two characters (typing log of the sessions that have one). */
  function transitionsSection(typing: TypingSessionResult[]): HTMLElement {
    const rows = slowTransitions(typing);
    return section(
      'Transitions les plus lentes',
      h('p', { class: 'note' }, 'Temps moyen entre deux touches justes consécutives (pauses de plus de 3 s ignorées), au moins 3 occurrences.'),
      rows.length
        ? dataTable(
            h('tr', {}, h('th', {}, 'Transition'), h('th', { class: 'num' }, 'Temps moyen'), h('th', { class: 'num' }, 'Occurrences')),
            ...rows.map((r) => {
              const [a, b] = [...r.bigram];
              return h('tr', {},
                h('td', {}, h('code', { class: 'sym', 'aria-hidden': 'true' }, displayChar(a) + displayChar(b)), h('span', { class: 'visually-hidden' }, `${charName(a)} puis ${charName(b)}`)),
                h('td', { class: 'num' }, `${Math.round(r.averageMs)} ms`),
                h('td', { class: 'num' }, String(r.count)),
              );
            }),
          )
        : empty(hasTypingLog(typing)
          ? 'Pas encore assez de données : chaque transition doit apparaître au moins 3 fois.'
          : 'Pas encore de données : les transitions sont mesurées sur les extraits tapés à partir de maintenant.'),
    );
  }

  /** Leitner mastery by category and progress in the 10 lessons, for each IDE in the filter. */
  function masterySection(): HTMLElement | null {
    if (!data || (filter.scope !== 'all' && filter.scope !== 'shortcuts')) return null;
    const ides = filter.scope === 'shortcuts' && filter.source !== 'all' ? [filter.source as Ide] : [...IDES];
    const runs = data.sessions.filter((s): s is ShortcutSessionResult => s.kind === 'shortcuts' && s.tutorialId !== undefined);
    return section(
      'Maîtrise des raccourcis',
      h('p', { class: 'note' }, 'D\'après les boîtes de Leitner actuelles (boîte 4 ou 5 = maîtrisé) et les leçons réussies, quelle que soit la période choisie.'),
      h(
        'div',
        { class: 'two-cols' },
        ...ides.map((ide) => {
          const list = data!.shortcutsByIde.get(ide) ?? [];
          const tutorials = data!.tutorialsByIde.get(ide) ?? [];
          const passed = tutorials.filter((t) => lessonStatus(runs, t.id).passed);
          return h(
            'div',
            { class: 'mastery' },
            h('h3', {}, IDE_LABELS[ide]),
            h(
              'ul',
              { class: 'mastery-bars' },
              ...masteryByCategory(list, data!.srs, CATEGORIES).map((r) =>
                h(
                  'li',
                  {},
                  // A break opportunity after the slash of "recherche/remplacement".
                  h('span', { class: 'mastery-name' }, r.category.replace('/', '/\u200b')),
                  h('span', { class: 'meter', role: 'progressbar', 'aria-label': `Maîtrise : ${r.category}`, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(r.score * 100), 'aria-valuetext': `${Math.round(r.score * 100)} %, ${r.mastered} maîtrisés sur ${r.total}` }, h('span', { style: `width:${r.score * 100}%` })),
                  h('span', { class: 'mastery-count' }, `${r.mastered} / ${r.total}`),
                ),
              ),
            ),
            h('p', { class: 'note' }, `Leçons réussies : ${passed.length} / ${tutorials.length}`),
            h(
              'ol',
              { class: 'lesson-pips', 'aria-label': `Leçons ${IDE_LABELS[ide]}` },
              ...tutorials.map((t) => {
                const ok = lessonStatus(runs, t.id).passed;
                return h('li', { class: ok ? 'done' : '', title: `Leçon ${t.order} : ${t.title}${ok ? ' (réussie)' : ''}` }, h('span', { class: 'visually-hidden' }, `Leçon ${t.order}, ${t.title} : ${ok ? 'réussie' : 'pas encore réussie'}`), h('span', { 'aria-hidden': 'true' }, String(t.order)));
              }),
            ),
          );
        }),
      ),
    );
  }

  function render(d: StatsData, notice: string): void {
    data = d;
    const { sessions, shortcuts, items } = d;
    const filtered = filterSessions(sessions, filter, localDayKey(new Date()));
    const typing = typingResults(filtered);
    const sc = shortcutResults(filtered);
    const so = shortcutOverview(sc);
    const rows = perShortcut(sc);
    const symbols = missedSymbols(typing);
    const languages = byLanguage(typing);
    const records = bestRuns(typing);
    const showCode = filter.scope === 'all' || filter.scope === 'code';
    const showCommands = filter.scope === 'all' || filter.scope === 'commands';
    const showShortcuts = filter.scope === 'all' || filter.scope === 'shortcuts';
    const times = shortcutTimePoints(sc, (r) => `${IDE_LABELS[r.ide]}, ${r.attempts.filter((a) => a.correct).length} / ${r.attempts.length} justes`);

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
            h('a', { class: 'btn btn-ink', href: '#/code' }, 'Taper un extrait'),
            h('a', { class: 'btn btn-outline-ink', href: '#/shortcuts' }, 'S\'entraîner aux raccourcis'),
            h('a', { class: 'btn btn-outline-ink', href: '#/tutorials' }, 'Suivre un tutoriel'),
          ),
        ),
        backupSection(false, notice),
      );
      return;
    }
    append(
      root,
      h('header', { class: 'mode-header' }, h('h1', {}, 'Statistiques'), h('p', { class: 'intro' }, `${sessions.length} sessions enregistrées dans ce navigateur.`)),
      filterBar(sessions),
      filtered.length === 0
        ? h(
            'div',
            { class: 'empty-state' },
            h('p', {}, 'Aucune session pour ces filtres.'),
            h('div', { class: 'toolbar' }, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => setFilter(DEFAULT_STATS_FILTER) }, 'Réinitialiser les filtres')),
          )
        : null,
      filtered.length
        ? h(
            'div',
            { class: 'three-cols' },
            showCode ? typingCards(familyResults(typing, 'code'), 'Code', 'extraits tapés') : null,
            showCommands ? typingCards(familyResults(typing, 'commands'), 'Commandes', 'commandes tapées') : null,
            showShortcuts
              ? section(
                  'Raccourcis',
                  h(
                    'div',
                    { class: 'cards' },
                    card('raccourcis tentés', String(so.attempts)),
                    card('taux de réussite', so.attempts ? formatPercent(so.successRate) : '–'),
                    card('temps moyen par raccourci', so.averageCorrectMs ? formatSeconds(so.averageCorrectMs) : '–'),
                  ),
                )
              : null,
          )
        : null,
      typingCharts(typing, items),
      showShortcuts && times.length
        ? section(
            'Temps de réponse aux raccourcis',
            timeChart([{ points: times, color: 'var(--ink)', label: 'secondes par raccourci (réponses justes)', dots: true }], {
              title: 'Temps moyen de réponse aux raccourcis, par session',
              formatY: (v) => `${v.toFixed(1)} s`,
              formatValue: (v) => `${v.toFixed(2)} s`,
            }),
          )
        : null,
      masterySection(),
      typing.length
        ? h(
            'div',
            { class: 'two-cols' },
            section(
              'Symboles les plus ratés',
              symbols.length
                ? dataTable(
                    h('tr', {}, h('th', {}, 'Caractère'), h('th', { class: 'num' }, 'Fautes')),
                    ...symbols.map((r) => h('tr', {}, h('td', {}, h('code', { class: 'sym' }, displayChar(r.key))), h('td', { class: 'num' }, String(r.count)))),
                  )
                : empty('Aucune faute enregistrée.'),
            ),
            section(
              'Par langage',
              dataTable(
                h('tr', {}, h('th', {}, 'Langage'), h('th', { class: 'num' }, 'Sessions'), h('th', { class: 'num' }, 'Mots/min moyen'), h('th', { class: 'num' }, 'Meilleur'), h('th', { class: 'num' }, 'Précision')),
                ...languages.map((l) => h('tr', {},
                  h('td', {}, sourceLabel(l.language)),
                  h('td', { class: 'num' }, String(l.sessions)),
                  h('td', { class: 'num' }, String(Math.round(l.averageWpm))),
                  h('td', { class: 'num' }, String(Math.round(l.bestWpm))),
                  h('td', { class: 'num' }, formatPercent(l.averageAccuracy)),
                )),
              ),
            ),
          )
        : null,
      typing.length ? transitionsSection(typing) : null,
      records.length
        ? section(
            'Tes records',
            dataTable(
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
      sc.length
        ? h(
            'div',
            { class: 'two-cols' },
            section(
              'Raccourcis les plus ratés',
              rows.some((r) => r.misses > 0)
                ? shortcutTable(mostMissedShortcuts(rows), shortcuts, (r) => `${r.misses} / ${r.attempts}`, 'Ratés')
                : empty('Aucun raté pour ces filtres.'),
            ),
            section(
              'Raccourcis les plus lents',
              rows.some((r) => r.averageCorrectMs > 0)
                ? shortcutTable(slowestShortcuts(rows), shortcuts, (r) => formatSeconds(r.averageCorrectMs), 'Temps moyen')
                : empty('Pas encore de données.'),
            ),
          )
        : null,
      filtered.length
        ? section(
            `Historique (${Math.min(HISTORY_LIMIT, filtered.length)} dernières sessions${filtered.length < sessions.length ? ' pour ces filtres' : ''})`,
            dataTable(
              h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Type'), h('th', {}, 'Détail'), h('th', { class: 'num' }, 'Résultat'), h('th', {}, h('span', { class: 'visually-hidden' }, 'Action'))),
              ...[...filtered].reverse().slice(0, HISTORY_LIMIT).map((s) => {
                if (s.kind === 'typing') {
                  return h('tr', {},
                    h('td', {}, formatDate(s.date)),
                    h('td', {}, sourceLabel(s.language), s.examId ? ', examen' : '', s.multi ? h('span', { class: 'badge multi' }, multiLabel(s.multi)) : null),
                    h('td', {}, items.get(s.itemId)?.title ?? s.itemId),
                    h('td', { class: 'num' }, `${Math.round(s.wpm)} mots/min, ${formatPercent(s.accuracy)}`),
                    h('td', { class: 'replay' }, replayLink(s, items, shortcuts)),
                  );
                }
                const ok = s.attempts.filter((a) => a.correct);
                return h('tr', {},
                  h('td', {}, formatDate(s.date)),
                  h('td', {}, `Raccourcis ${IDE_LABELS[s.ide]}`),
                  h('td', {}, s.examId ? 'examen' : s.mode === 'real' ? 'frappe réelle' : s.mode === 'recognition' ? 'reconnaissance' : s.review === 'srs' ? 'révision du jour' : s.dailyKey ? 'défi du jour' : s.tutorialId ? 'tutoriel' : 'tutoriel, révision des erreurs'),
                  h('td', { class: 'num' }, `${ok.length} / ${s.attempts.length}, ${ok.length ? formatSeconds(average(ok.map((a) => a.timeMs))) : '–'}`),
                  h('td', { class: 'replay' }, replayLink(s, items, shortcuts)),
                );
              }),
            ),
          )
        : null,
      backupSection(true, notice),
      h(
        'div',
        { class: 'toolbar section' },
        h('button', {
          class: 'btn btn-outline-ink',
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
