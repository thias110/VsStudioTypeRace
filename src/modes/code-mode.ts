// Code mode (and the Git / bash / PowerShell modules, which reuse it as is):
// type a snippet character by character, TypeRacer style.
import type { TypingItem } from '../data/schema.ts';
import { round } from '../engine/metrics.ts';
import { TypingSession } from '../engine/typing.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { TypingSessionResult, TypingSource } from '../storage/repository.ts';
import { charClasses } from '../ui/highlight.ts';
import { append, clear, formatPercent, formatSeconds, h } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';

export interface TypingModeOptions {
  title: string;
  intro: string;
  sources: { value: TypingSource; label: string }[];
}

type DifficultyFilter = 'all' | '1' | '2' | '3';

export function isSchoolStyle(item: TypingItem): boolean {
  return item.tags.includes('ecole');
}

export function displayChar(ch: string): string {
  if (ch === ' ') return '␣';
  if (ch === '\n') return '↵';
  return ch;
}

export function renderTypingMode(root: HTMLElement, opts: TypingModeOptions): Cleanup {
  let source: TypingSource = opts.sources[0].value;
  let difficulty: DifficultyFilter = 'all';
  let items: TypingItem[] = [];
  let item: TypingItem | null = null;
  let session: TypingSession | null = null;
  let spans: HTMLSpanElement[] = [];
  let baseClasses: string[] = [];
  let shownClasses: string[] = [];
  let saved = false;

  // ----- layout -----
  const sourceSelect = h(
    'select',
    { 'aria-label': 'Langage' },
    ...opts.sources.map((s) => h('option', { value: s.value }, s.label)),
  );
  const difficultySelect = h(
    'select',
    { 'aria-label': 'Difficulté' },
    h('option', { value: 'all' }, 'Toutes difficultés'),
    h('option', { value: '1' }, 'Facile (court)'),
    h('option', { value: '2' }, 'Moyen'),
    h('option', { value: '3' }, 'Difficile (long)'),
  );
  // Snippets written like the user's school projects carry the "ecole" tag.
  let schoolOnly = true;
  const schoolCheckbox = h('input', { type: 'checkbox', checked: true });
  const schoolToggle = h('label', { class: 'note', hidden: true }, schoolCheckbox, ' Style école seulement');
  const nextButton = h('button', { type: 'button' }, 'Autre extrait');
  const itemTitle = h('div', { class: 'item-title' });
  const stats = {
    wpm: h('strong', {}, '0'),
    accuracy: h('strong', {}, '100 %'),
    progress: h('strong', {}, '0 %'),
    time: h('strong', {}, '0.00 s'),
  };
  const progressBar = h('div', { class: 'progress-fill' });
  const code = h('pre', { class: 'code' });
  const input = h('textarea', {
    class: 'hidden-input',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-label': 'Zone de frappe',
  });
  const editor = h('div', { class: 'editor', tabindex: '-1' }, code, input, h('div', { class: 'focus-hint' }, 'Cliquez ici pour taper'));
  const result = h('div', { class: 'result', hidden: true });

  clear(root);
  append(
    root,
    h('header', { class: 'mode-header' }, h('h1', {}, opts.title), h('p', { class: 'intro' }, opts.intro)),
    h('div', { class: 'toolbar' }, sourceSelect, difficultySelect, schoolToggle, nextButton),
    itemTitle,
    h(
      'div',
      { class: 'live-stats' },
      h('span', {}, 'WPM ', stats.wpm),
      h('span', {}, 'Précision ', stats.accuracy),
      h('span', {}, 'Progression ', stats.progress),
      h('span', {}, 'Temps ', stats.time),
    ),
    h('div', { class: 'progress' }, progressBar),
    editor,
    h('p', { class: 'hint' }, 'Tab insère l\'indentation attendue (4 espaces max). Retour arrière corrige, Ctrl+Retour arrière efface un mot. Échap recommence.'),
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
    spans[Math.min(s.typed.length, spans.length - 1)]?.scrollIntoView({ block: 'nearest' });
    // Live speed is meaningless on the first keystrokes: wait one second before showing it.
    stats.wpm.textContent = s.finished || session.elapsedMs(now) >= 1000 ? String(Math.round(session.wpm(now))) : '–';
    stats.accuracy.textContent = formatPercent(session.accuracy());
    const progress = s.correctLength / s.target.length;
    stats.progress.textContent = formatPercent(progress);
    progressBar.style.width = `${progress * 100}%`;
    stats.time.textContent = formatSeconds(session.elapsedMs(now));
    editor.classList.toggle('has-error', s.errorIndex !== -1);
  }

  function start(next: TypingItem | null): void {
    item = next;
    saved = false;
    result.hidden = true;
    if (!item) {
      session = null;
      clear(code);
      itemTitle.textContent = 'Aucun extrait pour ce filtre.';
      return;
    }
    session = new TypingSession(item.code);
    clear(itemTitle);
    append(
      itemTitle,
      h('span', {}, item.title),
      h('span', { class: 'badge' }, `difficulté ${item.difficulty}`),
      ...item.tags.map((t) => h('span', { class: 'tag' }, t)),
      'source' in item ? h('a', { href: item.source, target: '_blank', rel: 'noreferrer' }, 'documentation officielle') : null,
    );
    buildCode();
    refresh();
    input.value = '';
    input.focus();
  }

  function pickRandom(): TypingItem | null {
    const school = schoolOnly && items.some(isSchoolStyle);
    const pool = items.filter((i) => (difficulty === 'all' || String(i.difficulty) === difficulty) && (!school || isSchoolStyle(i)));
    if (pool.length === 0) return null;
    const others = pool.length > 1 ? pool.filter((i) => i.id !== item?.id) : pool;
    return others[Math.floor(Math.random() * others.length)];
  }

  async function loadSource(): Promise<void> {
    items = await repository().listTypingItems(source);
    schoolToggle.hidden = !items.some(isSchoolStyle);
    start(pickRandom());
  }

  async function finish(): Promise<void> {
    if (!session || !item || saved) return;
    saved = true;
    const s = session.snapshot();
    const now = performance.now();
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
    };
    refresh();
    showResult(res);
    await repository().saveSession(res);
  }

  function showResult(res: TypingSessionResult): void {
    const errors = Object.entries(res.errorsByChar).sort((a, b) => b[1] - a[1]).slice(0, 6);
    clear(result);
    append(
      result,
      h('h2', {}, 'Extrait terminé'),
      h(
        'div',
        { class: 'result-grid' },
        h('div', {}, h('span', {}, 'WPM'), h('strong', {}, String(Math.round(res.wpm)))),
        h('div', {}, h('span', {}, 'Précision'), h('strong', {}, formatPercent(res.accuracy))),
        h('div', {}, h('span', {}, 'Temps'), h('strong', {}, formatSeconds(res.durationMs))),
        h('div', {}, h('span', {}, 'Frappes'), h('strong', {}, `${res.correctKeystrokes} / ${res.totalKeystrokes}`)),
      ),
      errors.length
        ? h('p', {}, 'Fautes sur : ', ...errors.map(([ch, n]) => h('span', { class: 'miss' }, h('code', {}, displayChar(ch)), ` ×${n}`)))
        : h('p', {}, 'Aucune faute.'),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'primary', onclick: () => start(pickRandom()) }, 'Extrait suivant (Entrée)'),
        h('button', { type: 'button', onclick: () => start(item) }, 'Recommencer (Échap)'),
      ),
    );
    result.hidden = false;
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
    if (e.key === 'Escape') {
      e.preventDefault();
      start(item);
      return;
    }
    if (session.finished) {
      if (e.key === 'Enter') {
        e.preventDefault();
        start(pickRandom());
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
    input.focus();
  });
  sourceSelect.addEventListener('change', () => {
    source = sourceSelect.value as TypingSource;
    void loadSource();
  });
  difficultySelect.addEventListener('change', () => {
    difficulty = difficultySelect.value as DifficultyFilter;
    start(pickRandom());
  });
  schoolCheckbox.addEventListener('change', () => {
    schoolOnly = schoolCheckbox.checked;
    start(pickRandom());
  });
  nextButton.addEventListener('click', () => start(pickRandom()));

  // Typing anywhere on the page goes to the snippet (the key itself is not lost).
  function onWindowKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target === input || target?.closest('select, button, a, input, textarea')) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key.length === 1 || ['Enter', 'Tab', 'Backspace', 'Escape'].includes(e.key)) {
      input.focus();
      if (e.key === 'Enter' && session && !session.finished) {
        e.preventDefault();
        session.type('\n', performance.now());
        refresh();
        if (session.finished) void finish();
      } else if (e.key.length !== 1) {
        onKeyDown(e);
      }
    }
  }
  window.addEventListener('keydown', onWindowKeyDown);

  const timer = window.setInterval(() => {
    if (session && !session.finished && session.snapshot().startedAt !== null) refresh();
  }, 250);

  void loadSource();

  return () => {
    window.clearInterval(timer);
    window.removeEventListener('keydown', onWindowKeyDown);
  };
}
