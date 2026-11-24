// Shortcut mode: the action is shown, the user presses the combination (real mode)
// or picks it among 4 (recognition mode). Each answer is timed.
import { CATEGORIES, IDES } from '../data/schema.ts';
import type { Category, Ide, Shortcut } from '../data/schema.ts';
import { filterShortcutsByDifficulty } from '../engine/filters.ts';
import type { DifficultyFilter } from '../engine/filters.ts';
import { canPracticeForReal, shuffle } from '../engine/session.ts';
import { WEAK_SHARE, buildWeakQueue, weakShortcuts } from '../engine/weakness.ts';
import type { ShortcutWeakness } from '../engine/weakness.ts';
import type { ShortcutMode } from '../engine/session.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import { append, clear, h } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, SAVE_FAILED_MESSAGE } from '../ui/labels.ts';
import { createShortcutDrill } from './shortcut-drill.ts';

const LENGTHS = [5, 10, 20];

export function segmented<T extends string>(options: [T, string][], current: T, onPick: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'segmented' },
    ...options.map(([value, label]) =>
      h('button', { type: 'button', class: value === current ? 'active' : '', 'aria-pressed': String(value === current), onclick: () => onPick(value) }, label),
    ),
  );
}

const DIFFICULTY_OPTIONS: [DifficultyFilter, string][] = [
  ['all', 'Toutes les difficultés'],
  ['1', 'Difficulté 1 (essentiels)'],
  ['2', 'Difficulté 2'],
  ['3', 'Difficulté 3 (avancés)'],
];

/** `params`: `replay=<session id>` replays the shortcuts of a saved session (from the statistics). */
export function renderShortcutMode(root: HTMLElement, params?: URLSearchParams): Cleanup {
  const prefs = repository().getPreferences().shortcuts ?? {};
  let ide: Ide = prefs.ide ?? 'vscode';
  let mode: ShortcutMode = prefs.mode ?? 'real';
  let category: Category | 'all' = (CATEGORIES as readonly string[]).includes(prefs.category ?? '') ? (prefs.category as Category) : 'all';
  let difficulty: DifficultyFilter = prefs.difficulty ?? 'all';
  let length = LENGTHS.includes(prefs.length ?? 0) ? prefs.length! : 10;
  let recognitionAll = prefs.recognitionAll ?? false;
  let weakOnly = prefs.weakOnly ?? false;
  let shortcuts: Shortcut[] = [];
  /** Weak points of the user, from the saved sessions (refreshed after each session). */
  let weak: ShortcutWeakness[] = [];
  const replayId = params?.get('replay') ?? null;
  /** Fixed queue of a replayed session (null: a random draw from the filters). */
  let replayQueue: Shortcut[] | null = null;

  function savePrefs(): void {
    repository().setPreferences({ shortcuts: { ide, mode, category, difficulty, length, recognitionAll, weakOnly } });
  }

  const setup = h('div', { class: 'setup' });
  const drill = createShortcutDrill({
    get ide() {
      return ide;
    },
    pool: () => shortcuts,
    modeFor: () => mode,
    onFinish: async (attempts) => {
      const saved = await repository().saveSession({
        kind: 'shortcuts',
        id: newSessionId(),
        date: new Date().toISOString(),
        ide,
        mode,
        attempts,
      });
      await refreshWeak();
      return {
        actions: [
          { label: 'Rejouer', onClick: startSession, primary: true },
          { label: 'Réglages', onClick: backToSetup },
        ],
        warning: saved ? undefined : SAVE_FAILED_MESSAGE,
      };
    },
    onQuit: backToSetup,
  });

  clear(root);
  append(
    root,
    h(
      'header',
      { class: 'mode-header' },
      h('h1', {}, 'Mode Raccourcis'),
      h('p', { class: 'intro' }, 'L\'action s\'affiche : exécute le raccourci au clavier, ou choisis la bonne combinaison en mode reconnaissance.'),
    ),
    setup,
    drill.element,
  );

  function pool(): Shortcut[] {
    const inCategory = filterShortcutsByDifficulty(shortcuts, difficulty).filter((s) => category === 'all' || s.category === category);
    if (mode === 'real') return inCategory.filter(canPracticeForReal);
    return recognitionAll ? inCategory : inCategory.filter((s) => !canPracticeForReal(s));
  }

  function renderSetup(): void {
    const available = pool();
    const notReal = filterShortcutsByDifficulty(shortcuts, difficulty).filter((s) => (category === 'all' || s.category === category) && !canPracticeForReal(s));
    const categorySelect = h(
      'select',
      { 'aria-label': 'Catégorie', onchange: (e: Event) => { category = (e.target as HTMLSelectElement).value as Category | 'all'; savePrefs(); renderSetup(); } },
      h('option', { value: 'all' }, 'Toutes les catégories'),
      ...CATEGORIES.map((c) => h('option', { value: c, selected: c === category }, c)),
    );
    const lengthSelect = h(
      'select',
      { 'aria-label': 'Nombre de raccourcis', onchange: (e: Event) => { length = Number((e.target as HTMLSelectElement).value); savePrefs(); } },
      ...LENGTHS.map((n) => h('option', { value: n, selected: n === length }, `${n} raccourcis`)),
    );
    const difficultySelect = h(
      'select',
      { 'aria-label': 'Difficulté', onchange: (e: Event) => { difficulty = (e.target as HTMLSelectElement).value as DifficultyFilter; savePrefs(); renderSetup(); } },
      ...DIFFICULTY_OPTIONS.map(([v, label]) => h('option', { value: v, selected: v === difficulty }, label)),
    );
    clear(setup);
    append(
      setup,
      h(
        'div',
        { class: 'toolbar' },
        segmented(IDES.map((i) => [i, IDE_LABELS[i]] as [Ide, string]), ide, (v) => { ide = v; savePrefs(); void load(); }),
        segmented<ShortcutMode>([['real', 'Frappe réelle'], ['recognition', 'Reconnaissance']], mode, (v) => { mode = v; savePrefs(); renderSetup(); }),
        categorySelect,
        difficultySelect,
        lengthSelect,
      ),
      mode === 'recognition'
        ? h(
            'label',
            { class: 'note' },
            h('input', { type: 'checkbox', checked: recognitionAll, onchange: (e: Event) => { recognitionAll = (e.target as HTMLInputElement).checked; savePrefs(); renderSetup(); } }),
            ' Inclure aussi les raccourcis jouables en frappe réelle',
          )
        : null,
      h(
        'p',
        { class: 'note' },
        mode === 'real'
          ? `${available.length} raccourcis jouables en frappe réelle. ${notReal.length} autres (réservés par le navigateur ou dépendants du clavier suisse) sont en mode reconnaissance.`
          : `${available.length} raccourcis disponibles en reconnaissance.`,
      ),
      mode === 'real'
        ? h('p', { class: 'note' }, 'Attention : une fausse manœuvre sur Ctrl+W ou Ctrl+T agit sur le navigateur, la page ne peut pas l\'empêcher.')
        : null,
      h(
        'label',
        { class: 'note' },
        h('input', { type: 'checkbox', checked: weakOnly, onchange: (e: Event) => { weakOnly = (e.target as HTMLInputElement).checked; savePrefs(); renderSetup(); } }),
        ` Mes points faibles : ${Math.round(WEAK_SHARE * 100)} % de raccourcis ratés ou lents, ${Math.round((1 - WEAK_SHARE) * 100)} % de rappel au hasard`,
      ),
      weakOnly ? h('p', { class: 'note weak-info' }, weakInfo(available)) : null,
      h('p', { class: 'note' }, 'Nouveau sur un éditeur ? Commence par l\'onglet ', h('a', { href: '#/tutorials' }, 'Tutoriels'), '.'),
      available.length === 0
        ? h(
            'div',
            { class: 'empty-state' },
            h('p', {}, 'Aucun raccourci ne correspond à ces filtres.'),
            h('div', { class: 'toolbar' }, h('button', { type: 'button', onclick: resetFilters }, 'Réinitialiser les filtres')),
          )
        : null,
      h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'primary', disabled: available.length === 0, onclick: startSession }, 'Commencer')),
    );
  }

  function resetFilters(): void {
    category = 'all';
    difficulty = 'all';
    recognitionAll = false;
    savePrefs();
    renderSetup();
  }

  async function refreshWeak(): Promise<void> {
    weak = weakShortcuts(await repository().listSessions());
  }

  /** What the weak-points mode will do with the current selection. */
  function weakInfo(available: readonly Shortcut[]): string {
    const ids = new Set(available.map((s) => s.id));
    const n = weak.filter((w) => ids.has(w.shortcutId)).length;
    if (n === 0) {
      return 'Pas encore assez d\'historique pour cette sélection (aucun raccourci raté ou lent) : le tirage sera aléatoire.';
    }
    const used = Math.min(n, Math.round(Math.min(length, available.length) * WEAK_SHARE));
    return `${n} point${n > 1 ? 's' : ''} faible${n > 1 ? 's' : ''} dans cette sélection : ${used} dans la prochaine session, le reste au hasard.`;
  }

  async function load(): Promise<void> {
    shortcuts = await repository().listShortcuts(ide);
    await refreshWeak();
    renderSetup();
  }

  /** Replays the shortcuts of a saved session, in the same mode (asked from the statistics). */
  async function replay(sessionId: string): Promise<boolean> {
    const s = (await repository().listSessions()).find((x) => x.id === sessionId);
    if (!s || s.kind !== 'shortcuts' || s.mode === 'mixed') return false;
    ide = s.ide;
    mode = s.mode;
    shortcuts = await repository().listShortcuts(ide);
    const byId = new Map(shortcuts.map((x) => [x.id, x]));
    const ids = [...new Set(s.attempts.map((a) => a.shortcutId))];
    const queue = ids.map((id) => byId.get(id)).filter((x): x is Shortcut => x !== undefined)
      .filter((x) => mode === 'recognition' || canPracticeForReal(x));
    if (queue.length === 0) return false;
    replayQueue = queue;
    renderSetup();
    startSession();
    return true;
  }

  function startSession(): void {
    const queue = replayQueue
      ? shuffle(replayQueue)
      : weakOnly
        ? buildWeakQueue(pool(), weak, length).queue
        : shuffle(pool()).slice(0, length);
    if (queue.length === 0) return;
    setup.hidden = true;
    drill.start(queue);
  }

  function backToSetup(): void {
    replayQueue = null;
    drill.stop();
    setup.hidden = false;
    renderSetup();
  }

  if (replayId) {
    void replay(replayId).then((ok) => {
      if (!ok) void load();
    });
  } else {
    void load();
  }

  return () => drill.destroy();
}
