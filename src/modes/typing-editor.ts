// The typing area shared by the Code mode (and the command modules) and the exam: the coloured
// snippet, the hidden textarea that receives the keys, and the TypeRacer rules of typing.ts.
import type { TypingItem } from '../data/schema.ts';
import { producesText } from '../engine/keys.ts';
import { round } from '../engine/metrics.ts';
import { TypingSession } from '../engine/typing.ts';
import { newSessionId } from '../storage/repository.ts';
import type { TypingSessionResult } from '../storage/repository.ts';
import { charClasses } from '../ui/highlight.ts';
import { clear, h } from '../ui/dom.ts';

/** The finished run as it is saved, with the compact typing log (slowest bigrams, pace checkpoints). */
export function typingResult(session: TypingSession, item: TypingItem, now: number, extra: Partial<TypingSessionResult> = {}): TypingSessionResult {
  const s = session.snapshot();
  const log = session.log();
  return {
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
    ...(Object.keys(log.slowBigrams).length ? { slowBigrams: log.slowBigrams } : {}),
    ...(log.paceCheckpointsMs ? { paceCheckpointsMs: log.paceCheckpointsMs } : {}),
    ...extra,
  };
}

export interface TypingEditorOptions {
  /** After every change (keys, Backspace, Tab): the screen redraws its figures. */
  onChange: () => void;
  /** The whole text was typed. */
  onFinish: () => void;
  /** Escape: the screen restarts the item (or ignores it). */
  onEscape: () => void;
  /** Enter once the text is finished (next item). */
  onEnterAfterFinish?: () => void;
  /** False while typing is not allowed yet (race countdown): the keys are ignored. */
  canType?: () => boolean;
  /** A key was ignored because `canType` said no. */
  onRefused?: () => void;
}

export interface TypingEditor {
  /** The slab with the code; put it in the page once. */
  element: HTMLElement;
  /** Said once when input stops after too many characters past a mistake (MAX_ERROR_RUN). */
  blockedNote: HTMLElement;
  /** Shows `item` and starts a new run on it (null: empties the slab). */
  load(item: TypingItem | null): TypingSession | null;
  readonly session: TypingSession | null;
  /** Redraws the characters (typed, wrong, cursor) and the blocked message. */
  render(): void;
  focus(): void;
  /** Stops listening to the keyboard (the screen is left). */
  destroy(): void;
}

export function createTypingEditor(opts: TypingEditorOptions): TypingEditor {
  let item: TypingItem | null = null;
  let session: TypingSession | null = null;
  let spans: HTMLSpanElement[] = [];
  let baseClasses: string[] = [];
  let shownClasses: string[] = [];

  const code = h('pre', { class: 'code' });
  const input = h('textarea', {
    class: 'hidden-input',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-label': 'Zone de frappe',
  });
  const element = h('div', { class: 'editor', tabindex: '-1' }, code, input, h('div', { class: 'focus-hint' }, 'Clique ici ou tape une touche pour commencer'));
  const blockedNote = h('p', { class: 'blocked-note', role: 'status', 'aria-live': 'polite' });

  function focus(): void {
    // preventScroll: the textarea is fixed at the top of the window, focusing it must not move the page.
    input.focus({ preventScroll: true });
  }

  function buildCode(): void {
    clear(code);
    spans = [];
    shownClasses = [];
    if (!item) return;
    baseClasses = charClasses(item.code, item.language);
    for (let i = 0; i < item.code.length; i++) {
      const ch = item.code[i];
      const span = h('span', {}, ch === '\n' ? '↵' : ch);
      spans.push(span);
      shownClasses.push('');
      code.appendChild(span);
      if (ch === '\n') code.appendChild(document.createTextNode('\n'));
    }
  }

  function render(): void {
    if (!session || !item) return;
    const s = session.snapshot();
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
    else element.scrollTop = 0;
    element.classList.toggle('has-error', s.errorIndex !== -1);
    const blockedText = s.blocked ? 'Trop de caractères après la faute : efface avec Retour arrière pour continuer.' : '';
    if (blockedNote.textContent !== blockedText) blockedNote.textContent = blockedText;
  }

  function changed(): void {
    opts.onChange();
    if (session?.finished) opts.onFinish();
  }

  function load(next: TypingItem | null): TypingSession | null {
    item = next;
    session = item ? new TypingSession(item.code) : null;
    blockedNote.textContent = '';
    element.classList.remove('has-error');
    buildCode();
    input.value = '';
    if (session) focus();
    return session;
  }

  /** Typing allowed now (always, except before the start of a race). */
  function allowed(): boolean {
    if (!opts.canType || opts.canType()) return true;
    opts.onRefused?.();
    return false;
  }

  // ----- input -----
  function feed(): void {
    if (!session) return;
    const text = input.value;
    input.value = '';
    if (!text || session.finished || !allowed()) return;
    session.type(text, performance.now());
    changed();
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!session) return;
    // Shift+Tab is never typed: it leaves the typing area, so the keyboard is never trapped in it.
    if (e.key === 'Tab' && e.shiftKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      opts.onEscape();
      return;
    }
    if (session.finished) {
      if (e.key === 'Enter' && opts.onEnterAfterFinish) {
        e.preventDefault();
        opts.onEnterAfterFinish();
      }
      return;
    }
    if ((e.key === 'Tab' || e.key === 'Backspace') && !allowed()) {
      e.preventDefault();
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
    changed();
  }

  input.addEventListener('keydown', onKeyDown);
  input.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) feed();
  });
  input.addEventListener('compositionend', feed);
  input.addEventListener('paste', (e) => e.preventDefault());
  input.addEventListener('drop', (e) => e.preventDefault());
  element.addEventListener('mousedown', (e) => {
    e.preventDefault();
    focus();
  });

  // Typing anywhere on the page goes to the snippet (the key itself is not lost).
  function onWindowKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target === input || target?.closest('select, button, a, input, textarea')) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Tab' && e.shiftKey) return;
    // The editor is not on screen (e.g. hidden result of an exam): leave the keys alone.
    if (!element.isConnected || element.closest('[hidden]')) return;
    // A dead key (Swiss French ^ ` ~) only focuses the field: the next key composes the character there.
    if (producesText(e.key) || ['Enter', 'Tab', 'Backspace', 'Escape'].includes(e.key)) {
      focus();
      if (e.key === 'Enter' && session && !session.finished) {
        e.preventDefault();
        if (!allowed()) return;
        session.type('\n', performance.now());
        changed();
      } else if (!producesText(e.key)) {
        onKeyDown(e);
      }
    }
  }
  window.addEventListener('keydown', onWindowKeyDown);

  return {
    element,
    blockedNote,
    load,
    get session() {
      return session;
    },
    render,
    focus,
    destroy() {
      window.removeEventListener('keydown', onWindowKeyDown);
    },
  };
}
