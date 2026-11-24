// Shortcut mode: the action is shown, the user presses the combination (real mode)
// or picks it among 4 (recognition mode). Each answer is timed.
import { CATEGORIES, IDES } from '../data/schema.ts';
import type { Category, Ide, Shortcut } from '../data/schema.ts';
import { canPracticeForReal, shuffle } from '../engine/session.ts';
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

export function renderShortcutMode(root: HTMLElement): Cleanup {
  let ide: Ide = 'vscode';
  let mode: ShortcutMode = 'real';
  let category: Category | 'all' = 'all';
  let length = 10;
  let recognitionAll = false;
  let shortcuts: Shortcut[] = [];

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
    const inCategory = shortcuts.filter((s) => category === 'all' || s.category === category);
    if (mode === 'real') return inCategory.filter(canPracticeForReal);
    return recognitionAll ? inCategory : inCategory.filter((s) => !canPracticeForReal(s));
  }

  function renderSetup(): void {
    const available = pool();
    const notReal = shortcuts.filter((s) => !canPracticeForReal(s));
    const categorySelect = h(
      'select',
      { 'aria-label': 'Catégorie', onchange: (e: Event) => { category = (e.target as HTMLSelectElement).value as Category | 'all'; renderSetup(); } },
      h('option', { value: 'all' }, 'Toutes les catégories'),
      ...CATEGORIES.map((c) => h('option', { value: c, selected: c === category }, c)),
    );
    const lengthSelect = h(
      'select',
      { 'aria-label': 'Nombre de raccourcis', onchange: (e: Event) => { length = Number((e.target as HTMLSelectElement).value); } },
      ...LENGTHS.map((n) => h('option', { value: n, selected: n === length }, `${n} raccourcis`)),
    );
    clear(setup);
    append(
      setup,
      h(
        'div',
        { class: 'toolbar' },
        segmented(IDES.map((i) => [i, IDE_LABELS[i]] as [Ide, string]), ide, (v) => { ide = v; void load(); }),
        segmented<ShortcutMode>([['real', 'Frappe réelle'], ['recognition', 'Reconnaissance']], mode, (v) => { mode = v; renderSetup(); }),
        categorySelect,
        lengthSelect,
      ),
      mode === 'recognition'
        ? h(
            'label',
            { class: 'note' },
            h('input', { type: 'checkbox', checked: recognitionAll, onchange: (e: Event) => { recognitionAll = (e.target as HTMLInputElement).checked; renderSetup(); } }),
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
    recognitionAll = false;
    renderSetup();
  }

  async function load(): Promise<void> {
    shortcuts = await repository().listShortcuts(ide);
    renderSetup();
  }

  function startSession(): void {
    const queue = shuffle(pool()).slice(0, length);
    if (queue.length === 0) return;
    setup.hidden = true;
    drill.start(queue);
  }

  function backToSetup(): void {
    drill.stop();
    setup.hidden = false;
    renderSetup();
  }

  void load();

  return () => drill.destroy();
}
