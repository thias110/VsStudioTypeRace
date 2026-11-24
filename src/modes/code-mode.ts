// Code mode (and the Git / bash / PowerShell modules, which reuse it as is):
// type a snippet character by character, TypeRacer style.
import type { TypingItem } from '../data/schema.ts';
import { DEFAULT_TYPING_FILTER, filterTypingItems, isSchoolStyle, tagCounts } from '../engine/filters.ts';
import type { DifficultyFilter, TypingFilter } from '../engine/filters.ts';
import { localDayKey } from '../engine/day.ts';
import { compareToBest, ghostProgress, personalBest } from '../engine/ghost.ts';
import { producesText } from '../engine/keys.ts';
import { round } from '../engine/metrics.ts';
import { boxCounts, cardKey, dailyQueue, emptySrs, gradeCommand, nextCard } from '../engine/srs.ts';
import type { DailyQueue, SrsState } from '../engine/srs.ts';
import { itemWeights, missedCharWeights, weightedPick } from '../engine/weakness.ts';
import { TypingSession } from '../engine/typing.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { TypingSessionResult, TypingSource } from '../storage/repository.ts';
import { charClasses } from '../ui/highlight.ts';
import { append, clear, formatPercent, formatSeconds, h } from '../ui/dom.ts';
import { SAVE_FAILED_MESSAGE, sourceLabel } from '../ui/labels.ts';
import { shareActions } from '../ui/share.ts';
import { boxMove, boxPips, boxSpread } from '../ui/srs-view.ts';
import type { Cleanup } from '../ui/dom.ts';

export interface TypingModeOptions {
  title: string;
  intro: string;
  sources: { value: TypingSource; label: string }[];
  /** Where the last filters of this screen are remembered. */
  prefsKey: 'code' | 'commands';
  /** From the URL (#/code?source=php&item=…): replay one item, e.g. from the statistics. */
  params?: URLSearchParams;
  /** Command lines get a daily spaced-repetition review (Leitner boxes); code snippets do not. */
  spacedRepetition?: boolean;
  /** Optional block shown under the title (the "Aujourd'hui" card of the Code page). */
  top?: () => HTMLElement;
}

const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = { 1: 'court', 2: 'moyen', 3: 'long' };

export function displayChar(ch: string): string {
  if (ch === ' ') return '␣';
  if (ch === '\n') return '↵';
  return ch;
}

export function renderTypingMode(root: HTMLElement, opts: TypingModeOptions): Cleanup {
  const saved0 = repository().getPreferences()[opts.prefsKey] ?? {};
  const isSource = (v: string | null | undefined): v is TypingSource => opts.sources.some((s) => s.value === v);
  const requestedItem = opts.params?.get('item') ?? null;
  /** Item asked as the challenge of the day (#/code?…&daily=1): its run is tagged with the day. */
  const dailyItemId = opts.params?.get('daily') === '1' ? requestedItem : null;
  const requestedSource = opts.params?.get('source');
  let source: TypingSource = isSource(requestedSource) ? requestedSource : isSource(saved0.source) ? saved0.source : opts.sources[0].value;
  const filter: TypingFilter = {
    difficulty: saved0.difficulty ?? DEFAULT_TYPING_FILTER.difficulty,
    schoolOnly: saved0.schoolOnly ?? DEFAULT_TYPING_FILTER.schoolOnly,
    tag: saved0.tag ?? DEFAULT_TYPING_FILTER.tag,
    query: saved0.query ?? DEFAULT_TYPING_FILTER.query,
  };
  /** Favour items rich in the characters the user misses ("points faibles"). */
  let weakFocus = saved0.weakFocus ?? false;
  /** Share of the typing mistakes per character, from the saved sessions. */
  let charWeights = new Map<string, number>();
  let items: TypingItem[] = [];
  let item: TypingItem | null = null;
  let session: TypingSession | null = null;
  let spans: HTMLSpanElement[] = [];
  let baseClasses: string[] = [];
  let shownClasses: string[] = [];
  let saved = false;
  /** Leitner boxes and every item of every source (the review mixes Git, bash and PowerShell). */
  let srs: SrsState = emptySrs();
  let allItems: TypingItem[] = [];
  /** The daily review in progress (null: free practice). */
  let review: { queue: TypingItem[]; index: number } | null = null;

  // ----- layout -----
  const sourceSelect = h(
    'select',
    { 'aria-label': 'Langage' },
    ...opts.sources.map((s) => h('option', { value: s.value, selected: s.value === source }, s.label)),
  );
  const difficultySelect = h(
    'select',
    { 'aria-label': 'Difficulté' },
    h('option', { value: 'all' }, 'Toutes les longueurs'),
    h('option', { value: '1' }, 'Court (1 à 4 lignes)'),
    h('option', { value: '2' }, 'Moyen (5 à 12 lignes)'),
    h('option', { value: '3' }, 'Long (13 à 30 lignes)'),
  );
  difficultySelect.value = filter.difficulty;
  const tagSelect = h('select', { 'aria-label': 'Thème (tag)' });
  const searchInput = h('input', { type: 'search', class: 'search', placeholder: 'Rechercher un titre', 'aria-label': 'Rechercher dans les titres', value: filter.query, maxlength: 100 });
  const countNote = h('p', { class: 'note count', 'aria-live': 'polite' });
  let topBlock: HTMLElement | null = opts.top ? opts.top() : null;
  const reviewBar = h('section', { class: 'review-block', hidden: !opts.spacedRepetition, 'aria-label': 'Révision du jour' });
  // Snippets written like the user's school projects carry the "ecole" tag.
  const schoolCheckbox = h('input', { type: 'checkbox', checked: filter.schoolOnly });
  const schoolToggle = h('label', { class: 'check', hidden: true }, schoolCheckbox, ' Style école seulement');
  const weakCheckbox = h('input', { type: 'checkbox', checked: weakFocus });
  const weakToggle = h('label', { class: 'check' }, weakCheckbox, ' Privilégier mes caractères ratés');
  const weakNote = h('p', { class: 'note weak-info' });
  const nextButton = h('button', { type: 'button' }, 'Autre extrait');
  const itemTitle = h('div', { class: 'item-title' });
  const filterBar = h('div', { class: 'toolbar' }, sourceSelect, difficultySelect, tagSelect, searchInput, schoolToggle, weakToggle, nextButton);
  const stats = {
    wpm: h('strong', {}, '–'),
    accuracy: h('strong', {}, '100 %'),
    time: h('strong', {}, '0.00 s'),
  };
  // The timing track: the red needle is the user, the ring is their best run on this snippet.
  const trackFill = h('div', { class: 'track-fill' });
  const needle = h('div', { class: 'needle' });
  const ghost = h('div', { class: 'ghost', hidden: true, title: 'Ton record sur cet extrait' });
  const ghostLabel = h('p', { class: 'track-legend' });
  /** Best earlier run on the current item, loaded when the item starts. */
  let best: TypingSessionResult | null = null;
  const code = h('pre', { class: 'code' });
  const input = h('textarea', {
    class: 'hidden-input',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-label': 'Zone de frappe',
  });
  const editor = h('div', { class: 'editor', tabindex: '-1' }, code, input, h('div', { class: 'focus-hint' }, 'Clique ici ou tape une touche pour commencer'));
  // Said once when input stops after too many characters past a mistake (MAX_ERROR_RUN).
  const blockedNote = h('p', { class: 'blocked-note', role: 'status', 'aria-live': 'polite' });
  // Live region: the verdict (and a failed save) is read out when the snippet is finished.
  const result = h('div', { class: 'result', hidden: true, 'aria-live': 'polite' });

  clear(root);
  append(
    root,
    h('header', { class: 'mode-header' }, h('h1', {}, opts.title), h('p', { class: 'intro' }, opts.intro)),
    topBlock,
    reviewBar,
    filterBar,
    countNote,
    weakNote,
    itemTitle,
    h(
      'div',
      { class: 'board' },
      h(
        'div',
        { class: 'readout' },
        h('div', { class: 'figure main' }, stats.wpm, h('span', {}, 'mots par minute')),
        h('div', { class: 'figure' }, stats.accuracy, h('span', {}, 'précision')),
        h('div', { class: 'figure' }, stats.time, h('span', {}, 'temps')),
      ),
      h('div', { class: 'track', 'aria-hidden': 'true' }, trackFill, ghost, needle),
      ghostLabel,
    ),
    editor,
    blockedNote,
    h('p', { class: 'hint' }, 'Tab insère l\'indentation attendue (4 espaces max), Maj+Tab sort de la zone de frappe. Retour arrière corrige, Ctrl+Retour arrière efface un mot. Échap recommence.'),
    result,
  );

  // ----- rendering -----
  function buildCode(): void {
    if (!item) return;
    clear(code);
    baseClasses = charClasses(item.code, item.language);
    spans = [];
    shownClasses = [];
    for (let i = 0; i < item.code.length; i++) {
      const ch = item.code[i];
      const span = h('span', {}, ch === '\n' ? '↵' : ch);
      spans.push(span);
      shownClasses.push('');
      code.appendChild(span);
      if (ch === '\n') code.appendChild(document.createTextNode('\n'));
    }
  }

  function refresh(): void {
    if (!session || !item) return;
    const s = session.snapshot();
    const now = performance.now();
    for (let i = 0; i < spans.length; i++) {
      let state = 'todo';
      if (i < s.correctLength) state = 'ok';
      else if (s.errorIndex !== -1 && i < s.typed.length) state = 'bad';
      if (i === s.typed.length && !s.finished) state += ' cursor';
      if (item.code[i] === '\n') state += ' nl';
      const cls = `${baseClasses[i]} ${state}`;
      if (shownClasses[i] !== cls) {
        spans[i].className = cls;
        shownClasses[i] = cls;
      }
    }
    // Follow the cursor once typing started; not before, so the top of the page (the
    // "Aujourd'hui" card, the filters) stays in view when a snippet is loaded.
    if (s.typed.length > 0) spans[Math.min(s.typed.length, spans.length - 1)]?.scrollIntoView({ block: 'nearest' });
    else editor.scrollTop = 0;
    // Live speed is meaningless on the first keystrokes: wait one second before showing it.
    const speedKnown = s.finished || session.elapsedMs(now) >= 1000;
    stats.wpm.textContent = speedKnown ? String(Math.round(session.wpm(now))) : '0';
    stats.wpm.classList.toggle('idle', !speedKnown);
    stats.accuracy.textContent = formatPercent(session.accuracy());
    const progress = s.correctLength / s.target.length;
    trackFill.style.width = `${progress * 100}%`;
    needle.style.left = `${progress * 100}%`;
    const elapsed = session.elapsedMs(now);
    const g = ghostProgress(best, elapsed);
    ghost.hidden = g === null;
    if (g !== null) {
      ghost.style.left = `${g * 100}%`;
      ghost.classList.toggle('ahead', s.startedAt !== null && g > progress && !s.finished);
    }
    stats.time.textContent = formatSeconds(elapsed);
    editor.classList.toggle('has-error', s.errorIndex !== -1);
    const blockedText = s.blocked ? 'Trop de caractères après la faute : efface avec Retour arrière pour continuer.' : '';
    if (blockedNote.textContent !== blockedText) blockedNote.textContent = blockedText;
  }

  function start(next: TypingItem | null): void {
    item = next;
    saved = false;
    result.hidden = true;
    if (!item) {
      session = null;
      clear(code);
      blockedNote.textContent = '';
      clear(itemTitle);
      append(
        itemTitle,
        h('p', { class: 'empty' }, 'Aucun extrait ne correspond à ces filtres.'),
        h('div', { class: 'toolbar' }, h('button', { type: 'button', onclick: resetFilters }, 'Réinitialiser les filtres')),
      );
      return;
    }
    session = new TypingSession(item.code);
    clear(itemTitle);
    append(
      itemTitle,
      h('h2', {}, item.title),
      h(
        'p',
        { class: 'meta' },
        h('span', { class: 'badge' }, DIFFICULTY_LABELS[item.difficulty]),
        ...item.tags.map((t) => h('span', { class: t === 'ecole' ? 'tag school' : 'tag' }, t === 'ecole' ? 'style école' : t)),
        'source' in item ? h('a', { href: item.source, target: '_blank', rel: 'noreferrer' }, 'Documentation officielle') : null,
        opts.spacedRepetition ? boxPips(srs.cards[cardKey('command', item.id)]?.box ?? null) : null,
      ),
    );
    buildCode();
    best = null;
    ghostLabel.textContent = '';
    refresh();
    input.value = '';
    input.focus({ preventScroll: true });
    void loadBest(item.id);
  }

  async function loadBest(itemId: string): Promise<void> {
    const runs = (await repository().listSessions()).filter((r): r is TypingSessionResult => r.kind === 'typing');
    if (item?.id !== itemId) return;
    best = personalBest(runs, itemId);
    ghostLabel.textContent = best
      ? `Ton record ici : ${Math.round(best.wpm)} mots/min en ${formatSeconds(best.durationMs)}. ${best.paceCheckpointsMs ? 'L\'anneau reprend ton rythme réel, ralentissements compris.' : 'L\'anneau avance à ce rythme, régulièrement (record enregistré avant le journal de frappe).'}`
      : 'Premier passage sur cet extrait : ton temps deviendra le record à battre.';
    refresh();
  }

  function savePrefs(): void {
    repository().setPreferences({ [opts.prefsKey]: { source, ...filter, weakFocus } });
  }

  function matching(): TypingItem[] {
    return filterTypingItems(items, filter);
  }

  function updateCount(): void {
    const n = matching().length;
    countNote.textContent = `${n} ${opts.prefsKey === 'code' ? 'extrait' : 'commande'}${n > 1 ? 's' : ''} sur ${items.length} correspond${n > 1 ? 'ent' : ''} aux filtres.`;
  }

  /** Tags of the current language, most used first; an unknown saved tag falls back to all. */
  function buildTagSelect(): void {
    const tags = tagCounts(items);
    if (filter.tag !== 'all' && !tags.some((t) => t.tag === filter.tag)) filter.tag = 'all';
    clear(tagSelect);
    append(
      tagSelect,
      h('option', { value: 'all' }, 'Tous les thèmes'),
      ...tags.map((t) => h('option', { value: t.tag, selected: t.tag === filter.tag }, `${t.tag} (${t.count})`)),
    );
    tagSelect.value = filter.tag;
    tagSelect.hidden = tags.length === 0;
  }

  /** Called when a filter control changes (it ends a review in progress). */
  function onFilterChange(): void {
    if (review) {
      review = null;
      renderReviewBar();
    }
    savePrefs();
    updateCount();
    start(pickRandom());
  }

  function pickRandom(): TypingItem | null {
    const pool = matching();
    if (pool.length === 0) return null;
    const others = pool.length > 1 ? pool.filter((i) => i.id !== item?.id) : pool;
    if (weakFocus) return weightedPick(others, itemWeights(others, charWeights));
    return others[Math.floor(Math.random() * others.length)];
  }

  function updateWeakNote(): void {
    if (!weakFocus) {
      weakNote.textContent = '';
      return;
    }
    const top = [...charWeights.keys()].slice(0, 6).map(displayChar);
    weakNote.textContent = top.length
      ? `Les extraits riches en ${top.join(' ')} sortent plus souvent (tes caractères les plus ratés).`
      : 'Pas encore de faute enregistrée : le tirage reste aléatoire.';
  }

  async function loadWeakness(): Promise<void> {
    charWeights = missedCharWeights(await repository().listSessions());
    updateWeakNote();
  }

  /** Back to the defaults: every length, school style when the language has it. */
  function resetFilters(): void {
    Object.assign(filter, DEFAULT_TYPING_FILTER);
    difficultySelect.value = filter.difficulty;
    schoolCheckbox.checked = filter.schoolOnly;
    searchInput.value = filter.query;
    tagSelect.value = filter.tag;
    onFilterChange();
  }

  /** `wanted`: an item id asked by the URL, started whatever the filters. */
  function todayQueue(): DailyQueue {
    // New cards come shortest first.
    const keys = [...allItems].sort((a, b) => a.difficulty - b.difficulty).map((i) => cardKey('command', i.id));
    return dailyQueue(srs, keys, localDayKey(new Date()));
  }

  /** The review bar: the button before the review, the position in the queue during it. */
  function renderReviewBar(): void {
    if (!opts.spacedRepetition) return;
    clear(reviewBar);
    // During the review the filters do not apply: hidden so they do not look active.
    filterBar.hidden = review !== null;
    countNote.hidden = review !== null;
    if (review) {
      append(
        reviewBar,
        h('h2', {}, `Révision du jour : ${Math.min(review.index + 1, review.queue.length)} sur ${review.queue.length}`),
        h('p', { class: 'note' }, 'Toutes les commandes dues, tous modules confondus. Au moins 90 % de précision et 25 mots/min font monter d\'une boîte.'),
        h('div', { class: 'toolbar' }, h('button', { type: 'button', onclick: quitReview }, 'Quitter la révision')),
      );
      return;
    }
    const q = todayQueue();
    const n = q.entries.length;
    append(
      reviewBar,
      h('h2', {}, 'Révision du jour'),
      h(
        'p',
        { class: 'note' },
        n
          ? `${q.reviewCount} révision${q.reviewCount > 1 ? 's' : ''} et ${q.newCount} nouvelle${q.newCount > 1 ? 's' : ''} commande${q.newCount > 1 ? 's' : ''} (20 au plus). `
          : 'Rien à réviser aujourd\'hui : reviens demain. ',
        'Juste et rapide : la boîte suivante. Juste mais lent : même boîte. Moins de 90 % de précision : boîte 1.',
      ),
      h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'primary', disabled: n === 0, onclick: startReview }, `Révision du jour (${n} ${n > 1 ? 'dues' : 'due'})`)),
      h('details', {}, h('summary', {}, 'Répartition dans les boîtes'), boxSpread(boxCounts(srs, allItems.map((i) => cardKey('command', i.id))))),
    );
  }

  async function loadReview(): Promise<void> {
    if (!opts.spacedRepetition) return;
    const [state, lists] = await Promise.all([repository().getSrs(), Promise.all(opts.sources.map((s) => repository().listTypingItems(s.value)))]);
    srs = state;
    allItems = lists.flat();
    renderReviewBar();
  }

  function startReview(): void {
    const byKey = new Map(allItems.map((i) => [cardKey('command', i.id), i]));
    const queue = todayQueue().entries.map((e) => byKey.get(e.key)).filter((i): i is TypingItem => i !== undefined);
    if (queue.length === 0) return;
    review = { queue, index: 0 };
    renderReviewBar();
    start(queue[0]);
  }

  function quitReview(): void {
    review = null;
    renderReviewBar();
    start(pickRandom());
  }

  /** Next item: the next one of the review, or a random one from the filters. */
  function goNext(): void {
    if (review) {
      review.index++;
      if (review.index < review.queue.length) {
        renderReviewBar();
        start(review.queue[review.index]);
        return;
      }
      review = null;
      renderReviewBar();
    }
    start(pickRandom());
  }

  async function loadSource(wanted: string | null = null): Promise<void> {
    items = await repository().listTypingItems(source);
    await loadWeakness();
    schoolToggle.hidden = !items.some(isSchoolStyle);
    buildTagSelect();
    updateCount();
    const asked = wanted ? (items.find((i) => i.id === wanted) ?? null) : null;
    start(asked ?? pickRandom());
  }

  async function finish(): Promise<void> {
    if (!session || !item || saved) return;
    saved = true;
    const s = session.snapshot();
    const now = performance.now();
    const log = session.log();
    const res: TypingSessionResult = {
      kind: 'typing',
      id: newSessionId(),
      date: new Date().toISOString(),
      itemId: item.id,
      language: item.language,
      chars: s.target.length,
      durationMs: Math.round(session.elapsedMs(now)),
      wpm: round(session.wpm(now), 1),
      accuracy: round(session.accuracy(), 4),
      totalKeystrokes: s.totalKeystrokes,
      correctKeystrokes: s.correctKeystrokes,
      errorsByChar: s.errorsByChar,
      ...(item.id === dailyItemId ? { dailyKey: localDayKey(new Date()) } : {}),
      ...(Object.keys(log.slowBigrams).length ? { slowBigrams: log.slowBigrams } : {}),
      ...(log.paceCheckpointsMs ? { paceCheckpointsMs: log.paceCheckpointsMs } : {}),
    };
    refresh();
    showResult(res);
    if (!(await repository().saveSession(res)) && item?.id === res.itemId && !result.hidden) {
      append(result, h('p', { class: 'save-error' }, SAVE_FAILED_MESSAGE));
    }
    if (!best || res.durationMs < best.durationMs) best = res;
    if (weakFocus) void loadWeakness();
    if (topBlock && opts.top) {
      // The "Aujourd'hui" card counts this run (goal, streak, challenge).
      const fresh = opts.top();
      topBlock.replaceWith(fresh);
      topBlock = fresh;
    }
    if (opts.spacedRepetition) {
      srs = await repository().getSrs();
      if (!review) renderReviewBar();
    }
  }

  /** The run as shared text / image: record compared to the best run before this one. */
  function shareFor(res: TypingSessionResult): HTMLElement {
    const cmp = compareToBest(res.durationMs, best);
    return shareActions({
      kind: 'typing',
      family: opts.prefsKey === 'code' ? 'Code' : 'Commandes',
      source: sourceLabel(res.language),
      title: item?.title ?? res.itemId,
      wpm: res.wpm,
      accuracy: res.accuracy,
      durationMs: res.durationMs,
      record: cmp.kind === 'first' ? { kind: 'first' } : cmp.kind === 'record' ? { kind: 'record', gainedMs: cmp.gainedMs } : { kind: 'slower', lostMs: cmp.lostMs },
      day: localDayKey(new Date()),
    });
  }

  function verdict(res: TypingSessionResult): { text: string; tone: string } {
    const cmp = compareToBest(res.durationMs, best);
    if (cmp.kind === 'first') return { text: `${Math.round(res.wpm)} mots par minute. C'est ton premier record sur cet extrait.`, tone: 'first' };
    if (cmp.kind === 'record') return { text: `Nouveau record : ${formatSeconds(cmp.gainedMs)} plus rapide que ton meilleur passage.`, tone: 'record' };
    return { text: `${formatSeconds(cmp.lostMs)} derrière ton record (${Math.round(best!.wpm)} mots/min).`, tone: 'slower' };
  }

  /** "Boîte 2 → 3": what this run does to the Leitner box of the command. */
  function boxNote(res: TypingSessionResult): HTMLElement | null {
    if (!opts.spacedRepetition) return null;
    const card = srs.cards[cardKey('command', res.itemId)];
    const after = nextCard(card, gradeCommand(res.accuracy, res.wpm), localDayKey(new Date()));
    return h('p', { class: 'note' }, boxMove(card?.box ?? null, after.box), ' ', boxPips(after.box));
  }

  function showResult(res: TypingSessionResult): void {
    const errors = Object.entries(res.errorsByChar).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const v = verdict(res);
    const last = review !== null && review.index + 1 >= review.queue.length;
    const nextLabel = review ? (last ? 'Terminer la révision (Entrée)' : 'Commande suivante (Entrée)') : opts.prefsKey === 'code' ? 'Extrait suivant (Entrée)' : 'Commande suivante (Entrée)';
    clear(result);
    result.className = `result ${v.tone}`;
    // Shown before it is filled, so screen readers see the content change in the live region.
    result.hidden = false;
    append(
      result,
      h('h2', {}, v.text),
      h(
        'div',
        { class: 'result-grid' },
        h('div', {}, h('strong', {}, String(Math.round(res.wpm))), h('span', {}, 'mots par minute')),
        h('div', {}, h('strong', {}, formatPercent(res.accuracy)), h('span', {}, 'précision')),
        h('div', {}, h('strong', {}, formatSeconds(res.durationMs)), h('span', {}, 'temps')),
        h('div', {}, h('strong', {}, `${res.correctKeystrokes}/${res.totalKeystrokes}`), h('span', {}, 'frappes justes')),
      ),
      errors.length
        ? h('p', { class: 'misses' }, 'À travailler : ', ...errors.map(([ch, n]) => h('span', { class: 'miss' }, h('code', {}, displayChar(ch)), ` ${n} fois`)))
        : h('p', { class: 'misses' }, 'Aucune faute.'),
      boxNote(res),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'primary', onclick: goNext }, nextLabel),
        h('button', { type: 'button', onclick: () => start(item) }, 'Recommencer (Échap)'),
      ),
      shareFor(res),
    );
  }

  // ----- input -----
  function feed(): void {
    if (!session) return;
    const text = input.value;
    input.value = '';
    if (!text || session.finished) return;
    session.type(text, performance.now());
    refresh();
    if (session.finished) void finish();
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!session) return;
    // Shift+Tab is never typed: it leaves the typing area, so the keyboard is never trapped in it.
    if (e.key === 'Tab' && e.shiftKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      start(item);
      return;
    }
    if (session.finished) {
      if (e.key === 'Enter') {
        e.preventDefault();
        goNext();
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      session.tab(performance.now());
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      if (e.ctrlKey) session.backspaceWord();
      else session.backspace();
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Delete'].includes(e.key)) {
      e.preventDefault();
      return;
    } else {
      return;
    }
    refresh();
    if (session.finished) void finish();
  }

  input.addEventListener('keydown', onKeyDown);
  input.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) feed();
  });
  input.addEventListener('compositionend', feed);
  input.addEventListener('paste', (e) => e.preventDefault());
  input.addEventListener('drop', (e) => e.preventDefault());
  editor.addEventListener('mousedown', (e) => {
    e.preventDefault();
    input.focus({ preventScroll: true });
  });
  sourceSelect.addEventListener('change', () => {
    source = sourceSelect.value as TypingSource;
    review = null;
    renderReviewBar();
    filter.tag = 'all';
    savePrefs();
    void loadSource();
  });
  difficultySelect.addEventListener('change', () => {
    filter.difficulty = difficultySelect.value as DifficultyFilter;
    onFilterChange();
  });
  tagSelect.addEventListener('change', () => {
    filter.tag = tagSelect.value;
    onFilterChange();
  });
  searchInput.addEventListener('input', () => {
    filter.query = searchInput.value;
    savePrefs();
    updateCount();
  });
  // The search applies on Enter (or when the field is left), not on every key: no new snippet per letter.
  searchInput.addEventListener('change', () => {
    filter.query = searchInput.value;
    onFilterChange();
  });
  weakCheckbox.addEventListener('change', () => {
    weakFocus = weakCheckbox.checked;
    savePrefs();
    void loadWeakness().then(() => start(pickRandom()));
  });
  schoolCheckbox.addEventListener('change', () => {
    filter.schoolOnly = schoolCheckbox.checked;
    onFilterChange();
  });
  nextButton.addEventListener('click', goNext);

  // Typing anywhere on the page goes to the snippet (the key itself is not lost).
  function onWindowKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target === input || target?.closest('select, button, a, input, textarea')) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Tab' && e.shiftKey) return;
    // A dead key (Swiss French ^ ` ~) only focuses the field: the next key composes the character there.
    if (producesText(e.key) || ['Enter', 'Tab', 'Backspace', 'Escape'].includes(e.key)) {
      input.focus({ preventScroll: true });
      if (e.key === 'Enter' && session && !session.finished) {
        e.preventDefault();
        session.type('\n', performance.now());
        refresh();
        if (session.finished) void finish();
      } else if (!producesText(e.key)) {
        onKeyDown(e);
      }
    }
  }
  window.addEventListener('keydown', onWindowKeyDown);

  const timer = window.setInterval(() => {
    if (session && !session.finished && session.snapshot().startedAt !== null) refresh();
  }, 250);

  void loadReview().then(() => loadSource(requestedItem));

  return () => {
    window.clearInterval(timer);
    window.removeEventListener('keydown', onWindowKeyDown);
  };
}
