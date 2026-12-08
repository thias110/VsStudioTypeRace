// Shortcut mode: the action is shown, the user presses the combination (real mode)
// or picks it among 4 (recognition mode). Each answer is timed.
import { CATEGORIES, IDES } from '../data/schema.ts';
import type { Category, Ide, Shortcut } from '../data/schema.ts';
import { filterShortcutsByDifficulty } from '../engine/filters.ts';
import type { DifficultyFilter } from '../engine/filters.ts';
import { canPracticeWithLock, lockMessage, practiceMode } from '../engine/keyboard-lock.ts';
import type { LockStatus } from '../engine/keyboard-lock.ts';
import { canPracticeForReal, shuffle } from '../engine/session.ts';
import { localDayKey } from '../engine/day.ts';
import { pickDailyShortcuts } from '../engine/daily.ts';
import { applyAnswer, boxCounts, cardKey, dailyQueue, emptySrs, gradeShortcut } from '../engine/srs.ts';
import type { DailyQueue, SrsState } from '../engine/srs.ts';
import { modeFor as lessonMode } from '../engine/tutorial.ts';
import { WEAK_SHARE, buildWeakQueue, weakShortcuts } from '../engine/weakness.ts';
import type { ShortcutWeakness } from '../engine/weakness.ts';
import type { ShortcutMode } from '../engine/session.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import { append, clear, dataTableWith, h, tableWrap } from '../ui/dom.ts';
import { createKeyboardLock, detectLockSupport } from '../ui/keyboard-lock.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, SAVE_FAILED_MESSAGE } from '../ui/labels.ts';
import { boxMove, boxPips, boxSpread } from '../ui/srs-view.ts';
import { shortcutView } from './recognition-mode.ts';
import { createShortcutDrill } from './shortcut-drill.ts';

const LENGTHS = [5, 10, 20];

export function segmented<T extends string>(options: [T, string][], current: T, onPick: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'btn-group segmented', role: 'group' },
    ...options.map(([value, label]) =>
      h('button', { type: 'button', class: value === current ? 'btn btn-outline-ink active' : 'btn btn-outline-ink', 'aria-pressed': String(value === current), onclick: () => onPick(value) }, label),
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
  /** Leitner boxes ("Révision du jour"), loaded with the shortcuts. */
  let srs: SrsState = emptySrs();
  /** True while the daily review runs: each shortcut is pressed for real when possible, like in the tutorials. */
  let reviewing = false;
  /** Day of the challenge being played (#/shortcuts?daily=1), null otherwise. */
  let dailyDay: string | null = null;
  /**
   * Keyboard Lock (experimental, Chromium): off by default and never saved, so the page never
   * goes full screen by surprise. While the lock holds, Ctrl+W, Ctrl+T, Ctrl+Tab… are pressed
   * for real; without it (refused, full screen left) they fall back to recognition.
   */
  let lockWanted = false;
  const lockSupport = detectLockSupport();
  let lockStatus: LockStatus = lockSupport === 'supported' ? 'off' : lockSupport;
  const lockLive = h('p', { class: 'note lock-live', role: 'status', 'aria-live': 'polite' });
  const kbLock = createKeyboardLock((status) => {
    lockStatus = status;
    // During a session the message goes above the question; in the setup, next to the switch.
    lockLive.textContent = setup.hidden && status !== 'off' ? lockMessage(status) : '';
    // Lost in the middle of a question that needed it: ask it again, in recognition.
    if (!kbLock.active) drill.reask((s) => !canPracticeForReal(s));
    if (!setup.hidden) renderSetup();
  });

  /** Review keys of the IDE's shortcuts, easiest first: the order in which new cards come. */
  function srsKeys(): string[] {
    return [...shortcuts].sort((a, b) => a.difficulty - b.difficulty).map((s) => cardKey('shortcut', s.id));
  }

  function todayQueue(): DailyQueue {
    return dailyQueue(srs, srsKeys(), localDayKey(new Date()));
  }

  function boxOf(s: Shortcut) {
    return srs.cards[cardKey('shortcut', s.id)]?.box ?? null;
  }

  function savePrefs(): void {
    repository().setPreferences({ shortcuts: { ide, mode, category, difficulty, length, recognitionAll, weakOnly } });
  }

  const setup = h('div', { class: 'setup' });
  const drill = createShortcutDrill({
    get ide() {
      return ide;
    },
    pool: () => shortcuts,
    get heading() {
      if (dailyDay) return 'Défi du jour';
      return reviewing ? 'Révision du jour : boîte actuelle à côté de la catégorie' : undefined;
    },
    modeFor: (s) => (reviewing || dailyDay ? lessonMode(s) : practiceMode(s, mode, kbLock.active)),
    shareContext: () => (dailyDay ? 'défi du jour' : reviewing ? 'révision du jour' : mode === 'real' ? 'frappe réelle' : 'reconnaissance'),
    badge: (s) => (reviewing ? boxPips(boxOf(s)) : null),
    onAnswer: (attempt, s) => {
      if (!reviewing) return null;
      const key = cardKey('shortcut', s.id);
      const before = srs.cards[key]?.box ?? null;
      srs = applyAnswer(srs, { key, grade: gradeShortcut(attempt.correct, attempt.timeMs, attempt.mode), day: localDayKey(new Date()) });
      void repository().saveSrs(srs);
      return boxMove(before, srs.cards[key].box);
    },
    onFinish: async (attempts) => {
      kbLock.release();
      const review = reviewing;
      const daily = dailyDay;
      const saved = await repository().saveSession({
        kind: 'shortcuts',
        id: newSessionId(),
        date: new Date().toISOString(),
        ide,
        mode: review || daily ? 'mixed' : mode,
        attempts,
        ...(review ? { review: 'srs' as const } : {}),
        ...(daily ? { dailyKey: daily } : {}),
      });
      await refreshWeak();
      srs = await repository().getSrs();
      const left = todayQueue().entries.length;
      if (daily) {
        return {
          actions: [
            { label: 'Retour à la page Code (carte Aujourd\'hui)', onClick: () => { location.hash = '#/code'; }, primary: true },
            { label: 'Réglages', onClick: backToSetup },
          ],
          warning: saved ? undefined : SAVE_FAILED_MESSAGE,
        };
      }
      return {
        actions: review
          ? [
              ...(left ? [{ label: `Continuer la révision (${left})`, onClick: startReview, primary: true }] : []),
              { label: 'Réglages', onClick: backToSetup, primary: left === 0 },
            ]
          : [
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
    lockLive,
    drill.element,
  );

  function pool(): Shortcut[] {
    const inCategory = filterShortcutsByDifficulty(shortcuts, difficulty).filter((s) => category === 'all' || s.category === category);
    if (mode === 'real') return inCategory.filter((s) => canPracticeForReal(s) || (lockWanted && canPracticeWithLock(s)));
    return recognitionAll ? inCategory : inCategory.filter((s) => !canPracticeForReal(s));
  }

  function renderSetup(): void {
    const available = pool();
    const notReal = filterShortcutsByDifficulty(shortcuts, difficulty).filter((s) => (category === 'all' || s.category === category) && !available.includes(s));
    const categorySelect = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Catégorie', onchange: (e: Event) => { category = (e.target as HTMLSelectElement).value as Category | 'all'; savePrefs(); renderSetup(); } },
      h('option', { value: 'all' }, 'Toutes les catégories'),
      ...CATEGORIES.map((c) => h('option', { value: c, selected: c === category }, c)),
    );
    const lengthSelect = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Nombre de raccourcis', onchange: (e: Event) => { length = Number((e.target as HTMLSelectElement).value); savePrefs(); } },
      ...LENGTHS.map((n) => h('option', { value: n, selected: n === length }, `${n} raccourcis`)),
    );
    const difficultySelect = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Difficulté', onchange: (e: Event) => { difficulty = (e.target as HTMLSelectElement).value as DifficultyFilter; savePrefs(); renderSetup(); } },
      ...DIFFICULTY_OPTIONS.map(([v, label]) => h('option', { value: v, selected: v === difficulty }, label)),
    );
    clear(setup);
    append(
      setup,
      h(
        'div',
        { class: 'toolbar' },
        segmented(IDES.map((i) => [i, IDE_LABELS[i]] as [Ide, string]), ide, (v) => { ide = v; savePrefs(); void load(); }),
      ),
      reviewBlock(),
      h('h2', { class: 'setup-title' }, 'Entraînement libre'),
      h(
        'div',
        { class: 'toolbar' },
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
      mode === 'real' ? lockBlock() : null,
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
            h('div', { class: 'toolbar' }, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: resetFilters }, 'Réinitialiser les filtres')),
          )
        : null,
      h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'btn btn-ink', disabled: available.length === 0, onclick: startSession }, 'Commencer')),
      masteryDetails(),
    );
  }

  /** Experimental switch: capture the browser's shortcuts in full screen (Keyboard Lock). */
  function lockBlock(): HTMLElement {
    const supported = lockSupport === 'supported';
    return h(
      'div',
      { class: 'lock-option' },
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: lockWanted && supported,
          disabled: !supported,
          'aria-describedby': 'lock-message',
          onchange: (e: Event) => {
            lockWanted = (e.target as HTMLInputElement).checked;
            if (!lockWanted) kbLock.release();
            lockStatus = lockWanted ? 'supported' : 'off';
            renderSetup();
          },
        }),
        ' Capturer les raccourcis du navigateur en plein écran ',
        h('span', { class: 'badge' }, 'expérimental'),
      ),
      h(
        'p',
        { class: 'note', id: 'lock-message' },
        lockWanted && supported && (lockStatus === 'supported' || lockStatus === 'off' || lockStatus === 'released')
          ? 'Au démarrage, la page passe en plein écran et demande la capture du clavier (Chrome, Edge). Ctrl+W, Ctrl+T, Ctrl+Tab… se tapent alors pour de vrai ; Alt+Tab, Alt+F4 et Ctrl+Maj+Échap restent au système. Échap quitte le plein écran. En cas de refus, ces raccourcis passent en reconnaissance.'
          : lockMessage(lockStatus),
      ),
    );
  }

  /** "Révision du jour": the due shortcuts of the IDE, in 5 Leitner boxes. */
  function reviewBlock(): HTMLElement {
    const q = todayQueue();
    const n = q.entries.length;
    return h(
      'section',
      { class: 'review-block', 'aria-labelledby': 'review-title' },
      h('h2', { id: 'review-title' }, 'Révision du jour'),
      h(
        'p',
        { class: 'note' },
        n
          ? `${q.reviewCount} révision${q.reviewCount > 1 ? 's' : ''} et ${q.newCount} nouveau${q.newCount > 1 ? 'x' : ''} pour ${IDE_LABELS[ide]} (20 au plus). `
          : 'Rien à réviser aujourd\'hui pour cet éditeur : reviens demain. ',
        'Juste et rapide : la boîte suivante, revue plus tard. Juste mais lent : même boîte. Erreur : retour en boîte 1.',
      ),
      h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'btn btn-ink', disabled: n === 0, onclick: startReview }, `Révision du jour (${n} ${n > 1 ? 'dues' : 'due'})`)),
      boxSpread(boxCounts(srs, srsKeys())),
    );
  }

  /** Box of every shortcut of the IDE, by category. */
  function masteryDetails(): HTMLElement {
    const byCategory = CATEGORIES.map((c) => [c, shortcuts.filter((s) => s.category === c)] as const).filter(([, list]) => list.length > 0);
    return h(
      'details',
      { class: 'mastery-details section' },
      h('summary', {}, `Maîtrise de chaque raccourci ${IDE_LABELS[ide]} (boîtes de Leitner)`),
      ...byCategory.map(([c, list]) =>
        tableWrap(
          dataTableWith(
            { caption: c },
            h('tr', {}, h('th', {}, 'Action'), h('th', {}, 'Raccourci'), h('th', {}, 'Boîte')),
            ...list.map((s) => h('tr', {}, h('td', {}, s.action), h('td', {}, shortcutView(s)), h('td', {}, boxPips(boxOf(s))))),
          ),
        ),
      ),
    );
  }

  function startReview(): void {
    const byKey = new Map(shortcuts.map((s) => [cardKey('shortcut', s.id), s]));
    const queue = todayQueue().entries.map((e) => byKey.get(e.key)).filter((s): s is Shortcut => s !== undefined);
    if (queue.length === 0) return;
    replayQueue = null;
    dailyDay = null;
    reviewing = true;
    setup.hidden = true;
    drill.start(queue);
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
    srs = await repository().getSrs();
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
    srs = await repository().getSrs();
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
    // From a click: the full screen request must come from the user's gesture.
    if (mode === 'real' && lockWanted && !kbLock.active) {
      const pending = kbLock.acquire();
      void pending.then(() => startQueue());
      return;
    }
    startQueue();
  }

  function startQueue(): void {
    const queue = replayQueue
      ? shuffle(replayQueue)
      : weakOnly
        ? buildWeakQueue(pool(), weak, length).queue
        : shuffle(pool()).slice(0, length);
    if (queue.length === 0) {
      kbLock.release();
      return;
    }
    reviewing = false;
    dailyDay = null;
    setup.hidden = true;
    // Says whether the browser's shortcuts are captured (or why not) above the first question.
    lockLive.textContent = mode === 'real' && lockWanted ? lockMessage(lockStatus) : '';
    drill.start(queue);
  }

  function backToSetup(): void {
    kbLock.release();
    lockLive.textContent = '';
    replayQueue = null;
    reviewing = false;
    dailyDay = null;
    drill.stop();
    setup.hidden = false;
    renderSetup();
  }

  /** Plays the 5 shortcuts of the day (asked from the "Aujourd'hui" card). */
  async function playDaily(): Promise<void> {
    await load();
    const day = localDayKey(new Date());
    const queue = pickDailyShortcuts(day, shortcuts, ide);
    if (queue.length === 0) return;
    replayQueue = null;
    reviewing = false;
    dailyDay = day;
    setup.hidden = true;
    drill.start(queue);
  }

  if (params?.get('daily') === '1') {
    void playDaily();
  } else if (replayId) {
    void replay(replayId).then((ok) => {
      if (!ok) void load();
    });
  } else {
    void load();
  }

  return () => {
    // Leaving the page gives the keyboard back and leaves full screen.
    kbLock.destroy();
    drill.destroy();
  };
}
