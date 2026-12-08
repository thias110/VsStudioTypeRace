// One quiz question on screen: text, optional code, options or a text field, timer, jokers,
// then the reveal. Shared by the solo quiz (quiz-mode.ts) and the multiplayer quiz
// (multi-mode.ts): the caller decides what an answer is worth, the board only shows it.
// Every text from the data goes through textContent (h() children are text nodes).
import { JOKER_IDS, TYPED_ANSWER_MAX_LENGTH } from '../engine/quiz.ts';
import type { JokerId, QuizAnswer } from '../engine/quiz.ts';
import { append, clear, h } from '../ui/dom.ts';
import { charClasses } from '../ui/highlight.ts';
import { JOKER_LABELS } from '../ui/labels.ts';

/** Prism grammar of the code shown with a question, by quiz category. */
const CODE_LANGUAGE: Record<string, string> = {
  php: 'php',
  slim: 'php',
  aweb: 'php',
  awebs2: 'php',
  csharp: 'csharp',
  aprog: 'csharp',
  aprog2: 'csharp',
  js: 'javascript',
  ajs: 'javascript',
  sql: 'sql',
  html: 'html-css',
  css: 'html-css',
  python: 'python',
  docker: 'dockerfile',
  linux: 'bash',
  git: 'bash',
};

export function codeLanguageOf(categoryId: string): string {
  return CODE_LANGUAGE[categoryId] ?? 'plain';
}

export interface BoardQuestion {
  /** 0-based. */
  index: number;
  total: number;
  question: string;
  code: string;
  codeLanguage: string;
  category: { name: string; color: string } | null;
  /** Official page the question comes from; none = "non sourcée". */
  source?: string;
  kind: 'choice' | 'typed';
  /** Display order (empty for a typed answer). */
  options: string[];
  limitMs: number;
}

export interface BoardReveal {
  correct: boolean;
  points: number;
  /** Multiple choice: index of the right option. */
  correctIndex: number | null;
  /** Typed answer: the expected answer. */
  display: string | null;
  /** Option picked by the player (null: none). */
  picked: number | null;
  /** Text typed by the player (null: none). */
  typed: string | null;
  /** Sentence announced (and shown) under the question. */
  message: string;
}

export interface BoardHandlers {
  onAnswer(answer: QuizAnswer): void;
  onJoker(joker: JokerId): void;
  /** Time is up before an answer. Called once per question. */
  onTimeout(): void;
}

export interface QuizBoard {
  el: HTMLElement;
  show(q: BoardQuestion): void;
  /** "+5 s": more time on the current question. */
  extend(ms: number): void;
  removeOptions(indexes: readonly number[]): void;
  showHint(mask: string, letters: number): void;
  /** No more answers (answer sent, or eliminated). */
  lock(message?: string): void;
  reveal(r: BoardReveal): void;
  setStatus(text: string): void;
  /** Jokers still available; `null` hides the bar (spectator). */
  setJokers(left: ReadonlySet<JokerId> | null): void;
  /** Removes timers and the keyboard listener. */
  destroy(): void;
}

const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];
const TICK_MS = 100;
/** Below this the timer turns red. */
const HURRY_MS = 5000;

/** Code on the dark slab, coloured by Prism, not typed. */
export function codeBlock(code: string, language: string): HTMLElement {
  const pre = h('pre', { class: 'code quiz-code-text' });
  const classes = charClasses(code, language);
  let start = 0;
  for (let i = 1; i <= code.length; i++) {
    if (i === code.length || classes[i] !== classes[start]) {
      append(pre, h('span', { class: classes[start] ?? '' }, code.slice(start, i)));
      start = i;
    }
  }
  return h('div', { class: 'quiz-code' }, pre);
}

export function createQuizBoard(handlers: BoardHandlers): QuizBoard {
  const status = h('p', { class: 'quiz-status mb-0', 'aria-live': 'off' });
  const counter = h('span', { class: 'quiz-counter' });
  const bar = h('div', { class: 'progress-bar', style: 'width: 100%' });
  const progress = h('div', { class: 'progress quiz-timer', role: 'progressbar', 'aria-label': 'Temps restant', 'aria-valuemin': 0, 'aria-valuemax': 100 }, bar);
  const seconds = h('span', { class: 'quiz-seconds', 'aria-hidden': 'true' });
  const head = h('div', { class: 'quiz-head' }, counter, seconds, status);
  const category = h('p', { class: 'quiz-category mb-2' });
  const question = h('h2', { class: 'quiz-question', tabindex: -1 });
  const code = h('div');
  const sourceLine = h('p', { class: 'quiz-source small' });
  const options = h('div', { class: 'quiz-options row g-2' });
  const typedForm = h('form', { class: 'quiz-typed', hidden: true });
  const typedInput = h('input', {
    class: 'form-control',
    type: 'text',
    maxlength: TYPED_ANSWER_MAX_LENGTH,
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Ta réponse',
  });
  const typedSend = h('button', { type: 'submit', class: 'btn btn-ink' }, 'Valider');
  append(typedForm, h('div', { class: 'input-group' }, typedInput, typedSend));
  const hint = h('p', { class: 'quiz-hint small', hidden: true });
  const jokers = h('div', { class: 'quiz-jokers', role: 'group', 'aria-label': 'Jokers (une fois par partie chacun)' });
  const feedback = h('p', { class: 'quiz-feedback', role: 'status', 'aria-live': 'polite' });
  const el = h('section', { class: 'quiz-board', 'aria-label': 'Question' }, head, progress, category, question, code, sourceLine, options, typedForm, hint, jokers, feedback);

  let current: BoardQuestion | null = null;
  let startedAt = 0;
  let limit = 0;
  let locked = true;
  let timedOut = false;
  let timer: number | undefined;
  let jokersLeft: ReadonlySet<JokerId> | null = new Set(JOKER_IDS);
  let optionButtons: HTMLButtonElement[] = [];

  function elapsed(): number {
    return performance.now() - startedAt;
  }

  function tick(): void {
    if (!current) return;
    const left = Math.max(0, limit - elapsed());
    const ratio = limit > 0 ? left / limit : 0;
    bar.style.width = `${(ratio * 100).toFixed(1)}%`;
    progress.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    progress.classList.toggle('hurry', left <= HURRY_MS);
    seconds.textContent = `${Math.ceil(left / 1000)} s`;
    if (left <= 0 && !locked && !timedOut) {
      timedOut = true;
      lockInputs();
      handlers.onTimeout();
    }
    if (left <= 0) stopTimer();
  }

  function stopTimer(): void {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  }

  function lockInputs(): void {
    locked = true;
    for (const b of optionButtons) b.disabled = true;
    typedInput.disabled = true;
    typedSend.disabled = true;
    renderJokers();
  }

  function answer(a: QuizAnswer): void {
    if (locked || !current) return;
    if (elapsed() > limit) return;
    lockInputs();
    handlers.onAnswer(a);
  }

  function pick(i: number): void {
    const b = optionButtons[i];
    if (!b || b.disabled) return;
    b.classList.add('is-picked');
    b.setAttribute('aria-pressed', 'true');
    answer({ choice: i, ms: elapsed() });
  }

  function renderJokers(): void {
    clear(jokers);
    jokers.hidden = jokersLeft === null;
    if (jokersLeft === null) return;
    for (const id of JOKER_IDS) {
      const available = jokersLeft.has(id);
      const applies = id !== 'fifty' || current?.kind === 'choice';
      append(
        jokers,
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm btn-outline-ink${available ? '' : ' used'}`,
            disabled: !available || !applies || locked,
            title: `${JOKER_LABELS[id].help}${available ? '' : ' (déjà utilisé)'}`,
            onclick: () => handlers.onJoker(id),
          },
          JOKER_LABELS[id].name,
        ),
      );
    }
  }

  function onKey(e: KeyboardEvent): void {
    if (!current || locked || current.kind !== 'choice' || e.ctrlKey || e.altKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    const i = /^[1-6]$/.test(k) ? Number(k) - 1 : KEYS.indexOf(k);
    if (i >= 0 && i < optionButtons.length) {
      e.preventDefault();
      pick(i);
    }
  }
  document.addEventListener('keydown', onKey);

  typedForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = typedInput.value.trim();
    if (!text) {
      typedInput.focus();
      return;
    }
    answer({ text, ms: elapsed() });
  });

  return {
    el,
    show(q) {
      current = q;
      startedAt = performance.now();
      limit = q.limitMs;
      locked = false;
      timedOut = false;
      counter.textContent = `Question ${q.index + 1} sur ${q.total}`;
      clear(category);
      if (q.category) {
        const dot = h('span', { class: 'quiz-dot', 'aria-hidden': 'true' });
        dot.style.background = q.category.color;
        append(category, dot, q.category.name);
      }
      question.textContent = q.question;
      clear(code);
      if (q.code) append(code, codeBlock(q.code, q.codeLanguage));
      clear(sourceLine);
      if (q.source) append(sourceLine, h('a', { href: q.source, target: '_blank', rel: 'noopener noreferrer' }, 'Source de la question'));
      else sourceLine.textContent = 'Question non sourcée (reprise de CodeDuel)';
      clear(options);
      optionButtons = q.options.map((text, i) =>
        h(
          'button',
          { type: 'button', class: 'btn btn-outline-ink quiz-option', 'aria-pressed': 'false', onclick: () => pick(i) },
          h('span', { class: 'quiz-key', 'aria-hidden': 'true' }, KEYS[i].toUpperCase()),
          h('span', { class: 'quiz-option-text' }, text),
        ),
      );
      for (const b of optionButtons) append(options, h('div', { class: 'col-12 col-md-6' }, b));
      options.hidden = q.kind !== 'choice';
      typedForm.hidden = q.kind !== 'typed';
      typedForm.classList.remove('is-correct', 'is-wrong');
      typedInput.value = '';
      typedInput.disabled = false;
      typedSend.disabled = false;
      typedInput.placeholder = 'Tape ta réponse puis Entrée';
      hint.hidden = true;
      feedback.textContent = '';
      feedback.className = 'quiz-feedback';
      renderJokers();
      stopTimer();
      tick();
      timer = window.setInterval(tick, TICK_MS);
      if (q.kind === 'typed') typedInput.focus();
      else question.focus();
    },
    extend(ms) {
      limit += ms;
      tick();
    },
    removeOptions(indexes) {
      for (const i of indexes) {
        const b = optionButtons[i];
        if (!b) continue;
        b.disabled = true;
        b.classList.add('is-removed');
        b.setAttribute('aria-label', `${b.textContent ?? ''} (retirée)`);
      }
    },
    showHint(mask, letters) {
      hint.hidden = false;
      hint.textContent = `Indice : ${mask} (${letters} lettre${letters > 1 ? 's' : ''})`;
      typedInput.placeholder = mask;
      typedInput.focus();
    },
    lock(message) {
      lockInputs();
      if (message) feedback.textContent = message;
    },
    reveal(r) {
      lockInputs();
      stopTimer();
      optionButtons.forEach((b, i) => {
        b.classList.remove('is-removed');
        if (i === r.correctIndex) b.classList.add('is-correct');
        else if (i === r.picked) b.classList.add('is-wrong');
        else b.classList.add('is-dim');
      });
      if (r.display !== null) {
        hint.hidden = false;
        hint.textContent = r.typed !== null && !r.correct ? `Réponse attendue : ${r.display} (toi : « ${r.typed} »)` : `Réponse attendue : ${r.display}`;
      }
      typedForm.classList.toggle('is-correct', r.display !== null && r.correct);
      typedForm.classList.toggle('is-wrong', r.display !== null && !r.correct && r.typed !== null);
      feedback.textContent = r.message;
      feedback.className = `quiz-feedback ${r.correct ? 'good' : 'bad'}`;
    },
    setStatus(text) {
      status.textContent = text;
    },
    setJokers(left) {
      jokersLeft = left;
      renderJokers();
    },
    destroy() {
      stopTimer();
      document.removeEventListener('keydown', onKey);
    },
  };
}
