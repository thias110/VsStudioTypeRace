// The drill shared by the Shortcut mode and the tutorials: a queue of shortcuts,
// one timed answer each, pressed for real or picked among 4 depending on `modeFor`.
import { shortcutSteps } from '../data/schema.ts';
import type { Ide, Shortcut } from '../data/schema.ts';
import { comboFromEvent, keyLabel } from '../engine/keys.ts';
import { ShortcutPrompt, recognitionChoices, summarizeAttempts } from '../engine/session.ts';
import type { ShortcutAttempt, ShortcutMode } from '../engine/session.ts';
import { append, clear, dataTable, formatPercent, formatSeconds, h, kbd, tableWrap } from '../ui/dom.ts';
import { localDayKey } from '../engine/day.ts';
import { IDE_LABELS } from '../ui/labels.ts';
import { shareActions } from '../ui/share.ts';
import { renderChoices, shortcutView } from './recognition-mode.ts';

const AUTO_NEXT_MS = 650;

export interface DrillAction {
  label: string;
  onClick: () => void;
  /** The primary action also runs on Enter once the drill is over. */
  primary?: boolean;
}

export interface DrillFinish {
  actions: DrillAction[];
  /** Short message shown on the result screen (e.g. the session could not be saved). */
  warning?: string;
}

export interface DrillOptions {
  ide: Ide;
  /** Every shortcut of the IDE: distractors for recognition questions come from here. */
  pool: () => readonly Shortcut[];
  modeFor: (s: Shortcut) => ShortcutMode;
  /** Saves the run and returns the buttons of the result screen (null: the caller shows its own result). */
  onFinish: (attempts: ShortcutAttempt[], queue: Shortcut[]) => Promise<DrillFinish | null>;
  onQuit: () => void;
  /** Optional heading shown above each question (e.g. the lesson title). */
  heading?: string;
  /** Optional element shown next to the category of each question (e.g. its Leitner box). */
  badge?: (s: Shortcut) => Node | null;
  /** Called after each answer; the returned text is added to the feedback (e.g. "Boîte 2 → 3"). */
  onAnswer?: (attempt: ShortcutAttempt, s: Shortcut) => string | null;
  /** What the session is, for the shared result ("frappe réelle", "leçon 3 : …"). */
  shareContext?: () => string;
  /** Wrong answers also go on by themselves after this delay (exam: no pause). Default: wait for Enter. */
  autoNextOnMistakeMs?: number;
}

export interface Drill {
  element: HTMLElement;
  start(queue: Shortcut[]): void;
  stop(): void;
  /** Asks the current question again (fresh timer, mode decided again) when `when` says so. */
  reask(when: (s: Shortcut) => boolean): void;
  destroy(): void;
}

type Phase = 'idle' | 'asking' | 'feedback' | 'done';

export function createShortcutDrill(opts: DrillOptions): Drill {
  const element = h('div', { class: 'drill', hidden: true });
  let phase: Phase = 'idle';
  let queue: Shortcut[] = [];
  let index = 0;
  let attempts: ShortcutAttempt[] = [];
  let prompt: ShortcutPrompt | null = null;
  let choices: Shortcut[] = [];
  let choiceButtons: ReturnType<typeof renderChoices> | null = null;
  let autoNext: number | undefined;
  let doneActions: DrillAction[] = [];
  /** Mode of the current question, decided once when it is asked (modeFor may change meanwhile). */
  let askedMode: ShortcutMode = 'recognition';

  const timerEl = h('span', {});
  // Live region: "Juste" / "Attendu : …" is read out after each answer.
  const status = h('div', { class: 'status', 'aria-live': 'polite' });

  function current(): Shortcut {
    return queue[index];
  }

  function currentMode(): ShortcutMode {
    return askedMode;
  }

  function start(q: Shortcut[]): void {
    window.clearTimeout(autoNext);
    queue = q;
    if (queue.length === 0) return;
    index = 0;
    attempts = [];
    element.hidden = false;
    ask();
  }

  function ask(): void {
    phase = 'asking';
    const s = current();
    askedMode = opts.modeFor(s);
    prompt = new ShortcutPrompt(s, performance.now());
    clear(element);
    clear(status);
    status.className = 'status';
    append(
      element,
      opts.heading ? h('div', { class: 'note' }, opts.heading) : null,
      h('div', { class: 'counter' }, h('span', {}, `Question ${index + 1} sur ${queue.length}, ${IDE_LABELS[opts.ide]}`), timerEl),
      h('div', { class: 'action' }, s.action),
      h('div', { class: 'category' }, s.category, opts.badge ? opts.badge(s) : null),
    );
    if (currentMode() === 'real') {
      append(status, h('span', { class: 'note' }, 'Exécute le raccourci…'));
      append(element, status);
    } else {
      choices = recognitionChoices(s, opts.pool(), (x) => shortcutSteps(x).map((st) => st.join('+')).join(' '));
      choiceButtons = renderChoices(choices, choose);
      append(element, choiceButtons.element, status, h('p', { class: 'note' }, 'Touches 1 à 4 pour répondre.'));
    }
    append(element, h('div', { class: 'toolbar', style: 'justify-content:center' }, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: quit }, 'Arrêter')));
  }

  function record(correct: boolean, answer: string): ShortcutAttempt {
    const attempt: ShortcutAttempt = {
      shortcutId: current().id,
      mode: currentMode(),
      correct,
      timeMs: Math.round(performance.now() - (prompt?.shownAt ?? performance.now())),
      answer,
    };
    attempts.push(attempt);
    return attempt;
  }

  function showFeedback(attempt: ShortcutAttempt, pressed?: string[][]): void {
    phase = 'feedback';
    const extra = opts.onAnswer?.(attempt, current()) ?? null;
    clear(status);
    if (attempt.correct) {
      status.className = 'status ok';
      append(status, h('span', {}, `Juste, en ${formatSeconds(attempt.timeMs)}`));
      if (extra) append(status, h('span', { class: 'note' }, extra));
      autoNext = window.setTimeout(next, AUTO_NEXT_MS);
    } else {
      status.className = 'status bad';
      append(status, h('span', {}, 'Attendu : ', shortcutView(current())));
      if (pressed?.length) {
        const seq = h('span', { class: 'note' }, 'Tapé : ');
        for (const step of pressed) append(seq, kbd(step, keyLabel));
        append(status, seq);
      }
      if (extra) append(status, h('span', { class: 'note' }, extra));
      append(status, h('button', { type: 'button', class: 'btn btn-ink', onclick: next }, 'Suivant (Entrée)'));
      if (opts.autoNextOnMistakeMs !== undefined) autoNext = window.setTimeout(next, opts.autoNextOnMistakeMs);
    }
  }

  function choose(i: number): void {
    if (phase !== 'asking' || currentMode() !== 'recognition') return;
    const right = choices.indexOf(current());
    choiceButtons?.reveal(i, right);
    const attempt = record(i === right, shortcutSteps(choices[i]).map((st) => st.join('+')).join(' '));
    showFeedback(attempt);
  }

  function next(): void {
    window.clearTimeout(autoNext);
    if (phase !== 'feedback') return;
    index++;
    if (index >= queue.length) void finish();
    else ask();
  }

  async function finish(): Promise<void> {
    phase = 'done';
    const summary = summarizeAttempts(attempts);
    // Read before onFinish, which may reset the state the context comes from.
    const context = opts.shareContext?.() ?? '';
    const done = await opts.onFinish(attempts, queue);
    if (!done) return;
    doneActions = done.actions;
    const missed = attempts.filter((a) => !a.correct).map((a) => queue.find((s) => s.id === a.shortcutId)!);
    clear(element);
    append(
      element,
      h('h2', {}, 'Session terminée'),
      h(
        'div',
        { class: 'result-grid' },
        h('div', {}, h('span', {}, 'Réussis'), h('strong', {}, `${summary.correct} / ${summary.attempts}`)),
        h('div', {}, h('span', {}, 'Taux'), h('strong', {}, formatPercent(summary.successRate))),
        h('div', {}, h('span', {}, 'Temps moyen (réussis)'), h('strong', {}, summary.correct ? formatSeconds(summary.averageCorrectMs) : '–')),
      ),
      missed.length
        ? tableWrap(
            dataTable(
              h('tr', {}, h('th', {}, 'À revoir'), h('th', {}, 'Raccourci')),
              ...missed.map((s) => h('tr', {}, h('td', {}, s.action), h('td', {}, shortcutView(s)))),
            ),
            'table-wrap section',
          )
        : h('p', {}, 'Sans faute.'),
      done.warning ? h('p', { class: 'save-error' }, done.warning) : null,
      shareActions({
        kind: 'shortcuts',
        ide: IDE_LABELS[opts.ide],
        context,
        correct: summary.correct,
        attempts: summary.attempts,
        averageCorrectMs: summary.averageCorrectMs,
        day: localDayKey(new Date()),
      }),
      h(
        'div',
        { class: 'toolbar', style: 'justify-content:center' },
        ...doneActions.map((a) =>
          h('button', { type: 'button', class: a.primary ? 'btn btn-ink' : 'btn btn-outline-ink', onclick: a.onClick }, a.primary ? `${a.label} (Entrée)` : a.label),
        ),
      ),
    );
  }

  /** Hides the drill and stops listening to answers (also after the result screen). */
  function stop(): void {
    window.clearTimeout(autoNext);
    phase = 'idle';
    prompt = null;
    element.hidden = true;
  }

  function quit(): void {
    stop();
    opts.onQuit();
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (phase === 'idle') return;
    if (phase === 'done') {
      // Enter on a focused button or field (e.g. "Copier le résultat") keeps its own meaning.
      if ((e.target as Element | null)?.closest?.('button, a, input, textarea, select')) return;
      const primary = doneActions.find((a) => a.primary);
      if (e.key === 'Enter' && primary) {
        e.preventDefault();
        primary.onClick();
      }
      return;
    }
    if (phase === 'feedback') {
      e.preventDefault();
      if (e.key === 'Enter') next();
      return;
    }
    // phase === 'asking'
    if (currentMode() === 'recognition') {
      const n = /^Digit([1-4])$|^Numpad([1-4])$/.exec(e.code);
      if (n) {
        e.preventDefault();
        choose(Number(n[1] ?? n[2]) - 1);
      }
      return;
    }
    // Real mode: swallow everything so the browser does not act on the keys.
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || !prompt) return;
    const combo = comboFromEvent({
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      altGraph: e.getModifierState('AltGraph'),
    });
    const res = prompt.press(combo);
    if (res === 'ignored') return;
    if (res === 'next-step') {
      clear(status);
      append(status, h('span', { class: 'pending-chord' }, kbd(combo!, keyLabel), ' … puis ?'));
      return;
    }
    const pressed = prompt.pressedSteps;
    const attempt = record(res === 'correct', pressed.map((st) => st.join('+')).join(' '));
    showFeedback(attempt, pressed);
  }

  // Releasing Alt alone would focus the browser menu: block it while drilling.
  function onKeyUp(e: KeyboardEvent): void {
    if (phase === 'asking' && currentMode() === 'real') e.preventDefault();
  }

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  const ticker = window.setInterval(() => {
    if (phase === 'asking' && prompt) timerEl.textContent = formatSeconds(performance.now() - prompt.shownAt);
  }, 100);

  return {
    element,
    start,
    stop,
    reask(when) {
      if (phase !== 'asking' || !queue[index] || !when(queue[index])) return;
      window.clearTimeout(autoNext);
      ask();
    },
    destroy() {
      window.clearTimeout(autoNext);
      window.clearInterval(ticker);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    },
  };
}
