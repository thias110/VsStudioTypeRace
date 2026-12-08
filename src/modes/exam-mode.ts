// Exam mode: a timed session of 3 or 5 minutes. Snippets (or command lines) follow each other
// until the time is up, or 15 mixed shortcuts are asked in a row. Pass / fail verdict at the end,
// detail per item. Each run is saved like any other, tagged with the id of the exam.
import { COMMAND_MODULES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { CommandModule, Ide, Shortcut, SnippetLanguage, TypingItem } from '../data/schema.ts';
import {
  EXAM_MINUTES,
  SHORTCUT_EXAM_LENGTH,
  SHORTCUT_PASS_RATE,
  TYPING_PASS_ACCURACY,
  acceleratedClock,
  addShortcutAnswer,
  addTypingItem,
  createExam,
  dueAnnouncement,
  examVerdict,
  finishExam,
  formatCountdown,
  minutesToMs,
  remainingMs,
  spokenRemaining,
  startExam,
  tick,
} from '../engine/exam.ts';
import type { ExamKind, ExamMinutes, ExamState } from '../engine/exam.ts';
import { DEFAULT_TYPING_FILTER, filterTypingItems, isSchoolStyle } from '../engine/filters.ts';
import { shuffle } from '../engine/session.ts';
import type { ShortcutAttempt } from '../engine/session.ts';
import { modeFor as lessonMode } from '../engine/tutorial.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { TypingSessionResult } from '../storage/repository.ts';
import { append, clear, dataTableWith, formatPercent, formatSeconds, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { COMMAND_LABELS, IDE_LABELS, SAVE_FAILED_MESSAGE, SNIPPET_LABELS, sourceLabel } from '../ui/labels.ts';
import { shortcutView } from './recognition-mode.ts';
import { segmented } from './shortcut-mode.ts';
import { createShortcutDrill } from './shortcut-drill.ts';
import type { Drill } from './shortcut-drill.ts';
import { createTypingEditor, typingResult } from './typing-editor.ts';
import type { TypingEditor } from './typing-editor.ts';

const KIND_LABELS: Record<ExamKind, string> = { code: 'Frappe de code', commands: 'Commandes', shortcuts: 'Raccourcis' };
/** A wrong shortcut answer goes on by itself after this delay: the exam has no pause. */
const MISTAKE_PAUSE_MS = 1500;
const TICK_MS = 200;

type CommandSource = CommandModule | 'all';

/** One line of the detail of a typing exam. */
interface TypingRow {
  title: string;
  language: string;
  finished: boolean;
  accuracy: number;
  wpm: number;
  typedChars: number;
  chars: number;
}

/** `params`: in development only, `vitesse=20` runs the exam clock 20 times faster (to try a whole exam). */
export function renderExamMode(root: HTMLElement, params?: URLSearchParams): Cleanup {
  const prefs = repository().getPreferences().exam ?? {};
  let kind: ExamKind = prefs.kind ?? 'code';
  let minutes: ExamMinutes = prefs.minutes ?? 3;
  let codeSource: SnippetLanguage = (SNIPPET_LANGUAGES as readonly string[]).includes(prefs.source ?? '') ? (prefs.source as SnippetLanguage) : 'php';
  let commandSource: CommandSource = (COMMAND_MODULES as readonly string[]).includes(prefs.source ?? '') ? (prefs.source as CommandModule) : 'all';
  let schoolOnly = prefs.schoolOnly ?? true;
  let ide: Ide = prefs.ide ?? 'vscode';
  const devSpeed = import.meta.env.DEV ? Number(params?.get('vitesse') ?? '1') : 1;
  const speed = Number.isFinite(devSpeed) && devSpeed >= 1 && devSpeed <= 100 ? devSpeed : 1;

  // ----- state of the exam in progress -----
  let exam: ExamState | null = null;
  let clock: () => number = () => performance.now();
  let examId = '';
  let ended = false;
  let saveFailed = false;
  let lastAnnounced: number | null = null;
  let timer: number | undefined;
  // Typing exams
  let pool: TypingItem[] = [];
  let queue: TypingItem[] = [];
  let item: TypingItem | null = null;
  let editor: TypingEditor | null = null;
  let rows: TypingRow[] = [];
  let snippetSaved = false;
  // Shortcut exams
  let shortcuts: Shortcut[] = [];
  let asked: Shortcut[] = [];
  let attempts: ShortcutAttempt[] = [];
  let drill: Drill | null = null;

  const setup = h('section', { class: 'exam-setup', 'aria-label': 'Réglages de l\'examen' });
  const countdown = h('strong', { class: 'exam-countdown', 'aria-hidden': 'true' }, '0:00');
  const timeBar = h('span', {});
  // Read out every full minute, then at 30 s and 10 s (not every second).
  const announcer = h('p', { class: 'visually-hidden', 'aria-live': 'polite', role: 'status' });
  const progress = h('p', { class: 'exam-progress' });
  const itemTitle = h('div', { class: 'item-title' });
  const work = h('div', { class: 'exam-work' });
  const run = h(
    'section',
    { class: 'exam-run', hidden: true, 'aria-label': 'Examen en cours' },
    h(
      'div',
      { class: 'exam-board' },
      h('div', { class: 'figure main', role: 'timer', 'aria-label': 'Temps restant' }, countdown, h('span', {}, 'temps restant')),
      h('div', { class: 'exam-side' }, progress, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => quit() }, 'Abandonner l\'examen')),
    ),
    h('div', { class: 'exam-timebar', 'aria-hidden': 'true' }, timeBar),
    announcer,
    itemTitle,
    work,
  );
  const result = h('section', { class: 'result exam-result', hidden: true, 'aria-label': 'Résultat de l\'examen' });

  clear(root);
  append(
    root,
    h(
      'header',
      { class: 'mode-header' },
      h('h1', {}, 'Examen'),
      h('p', { class: 'intro' }, 'Une épreuve chronométrée de 3 ou 5 minutes, sans pause : réussie ou échouée selon un seuil fixé à l\'avance.'),
    ),
    setup,
    run,
    result,
  );

  function savePrefs(): void {
    repository().setPreferences({ exam: { kind, minutes, source: kind === 'code' ? codeSource : commandSource === 'all' ? undefined : commandSource, schoolOnly, ide } });
  }

  // ----- setup -----
  async function renderSetup(): Promise<void> {
    const school = kind === 'code' ? (await repository().listTypingItems(codeSource)).some(isSchoolStyle) : false;
    clear(setup);
    append(
      setup,
      h('div', { class: 'toolbar' }, segmented<ExamKind>([['code', KIND_LABELS.code], ['commands', KIND_LABELS.commands], ['shortcuts', KIND_LABELS.shortcuts]], kind, (v) => { kind = v; savePrefs(); void renderSetup(); })),
      h(
        'div',
        { class: 'toolbar' },
        segmented<string>(EXAM_MINUTES.map((m) => [String(m), `${m} minutes`]), String(minutes), (v) => { minutes = Number(v) as ExamMinutes; savePrefs(); void renderSetup(); }),
        kind === 'code'
          ? h(
              'select',
              { class: 'form-select w-auto', 'aria-label': 'Langage', onchange: (e: Event) => { codeSource = (e.target as HTMLSelectElement).value as SnippetLanguage; savePrefs(); void renderSetup(); } },
              ...SNIPPET_LANGUAGES.map((l) => h('option', { value: l, selected: l === codeSource }, SNIPPET_LABELS[l])),
            )
          : null,
        kind === 'code' && school
          ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: schoolOnly, onchange: (e: Event) => { schoolOnly = (e.target as HTMLInputElement).checked; savePrefs(); } }), ' Style école seulement')
          : null,
        kind === 'commands'
          ? h(
              'select',
              { class: 'form-select w-auto', 'aria-label': 'Module', onchange: (e: Event) => { commandSource = (e.target as HTMLSelectElement).value as CommandSource; savePrefs(); } },
              h('option', { value: 'all' }, 'Tous les modules'),
              ...COMMAND_MODULES.map((m) => h('option', { value: m, selected: m === commandSource }, COMMAND_LABELS[m])),
            )
          : null,
        kind === 'shortcuts' ? segmented<Ide>([['vscode', IDE_LABELS.vscode], ['visualstudio', IDE_LABELS.visualstudio]], ide, (v) => { ide = v; savePrefs(); void renderSetup(); }) : null,
      ),
      h('div', { class: 'exam-rules' }, h('h2', {}, 'Règles'), rules()),
      speed > 1 ? h('p', { class: 'note' }, `Mode développement : chronomètre ${speed} fois plus rapide.`) : null,
      h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'btn btn-ink', onclick: () => void begin() }, `Commencer l'examen (${minutes} min)`)),
    );
  }

  function rules(): HTMLElement {
    if (kind === 'shortcuts') {
      return h(
        'ul',
        {},
        h('li', {}, `${SHORTCUT_EXAM_LENGTH} raccourcis ${IDE_LABELS[ide]} tirés au hasard, enchaînés sans pause, en ${minutes} minutes au plus.`),
        h('li', {}, 'Frappe réelle quand le navigateur laisse passer le raccourci, sinon choix parmi 4 (touches 1 à 4).'),
        h('li', {}, `Réussi avec au moins ${Math.ceil(SHORTCUT_EXAM_LENGTH * SHORTCUT_PASS_RATE)} bonnes réponses sur ${SHORTCUT_EXAM_LENGTH} (${Math.round(SHORTCUT_PASS_RATE * 100)} %) : une question sans réponse à la fin du temps compte comme fausse.`),
      );
    }
    return h(
      'ul',
      {},
      h('li', {}, `${kind === 'code' ? 'Des extraits' : 'Des commandes'} à la suite pendant ${minutes} minutes : le suivant arrive dès que le précédent est fini.`),
      h('li', {}, `Réussi avec au moins ${Math.round(TYPING_PASS_ACCURACY * 100)} % de précision (frappes justes sur frappes totales, ${kind === 'code' ? 'extrait' : 'commande'} inachevé${kind === 'code' ? '' : 'e'} compris).`),
      h('li', {}, 'Échap ne recommence pas pendant l\'examen. Chaque passage terminé est enregistré, marqué « examen » dans les statistiques.'),
    );
  }

  // ----- running -----
  async function begin(): Promise<void> {
    stopRun();
    ended = false;
    saveFailed = false;
    lastAnnounced = null;
    rows = [];
    attempts = [];
    examId = `exam-${newSessionId()}`;
    clock = speed > 1 ? acceleratedClock(() => performance.now(), speed) : () => performance.now();
    if (kind === 'shortcuts') {
      shortcuts = await repository().listShortcuts(ide);
      asked = shuffle(shortcuts).slice(0, SHORTCUT_EXAM_LENGTH);
      if (asked.length === 0) return;
    } else {
      pool = await loadPool();
      if (pool.length === 0) return;
      queue = [];
    }
    exam = startExam(createExam(kind, minutesToMs(minutes), kind === 'shortcuts' ? asked.length : 0), clock());
    setup.hidden = true;
    result.hidden = true;
    run.hidden = false;
    clear(work);
    clear(itemTitle);
    if (kind === 'shortcuts') startShortcuts();
    else startTyping();
    renderClock();
    timer = window.setInterval(onTick, TICK_MS);
  }

  async function loadPool(): Promise<TypingItem[]> {
    if (kind === 'code') {
      const items = await repository().listTypingItems(codeSource);
      const school = filterTypingItems(items, { ...DEFAULT_TYPING_FILTER, schoolOnly });
      return school.length ? school : items;
    }
    const modules = commandSource === 'all' ? [...COMMAND_MODULES] : [commandSource];
    return (await Promise.all(modules.map((m) => repository().listTypingItems(m)))).flat();
  }

  function startTyping(): void {
    editor = createTypingEditor({
      onChange: renderTyping,
      onFinish: () => void snippetDone(),
      // No restart during an exam: the keystrokes already typed count.
      onEscape: () => {},
    });
    append(work, editor.element, editor.blockedNote, h('p', { class: 'hint' }, 'Tab insère l\'indentation attendue, Maj+Tab sort de la zone de frappe. Retour arrière corrige. Pas de pause : le suivant arrive tout de suite.'));
    nextSnippet();
  }

  function nextSnippet(): void {
    if (queue.length === 0) queue = shuffle(pool.filter((i) => i.id !== item?.id).length ? pool.filter((i) => i.id !== item?.id) : pool);
    item = queue.shift() ?? null;
    snippetSaved = false;
    clear(itemTitle);
    if (item) append(itemTitle, h('h2', {}, item.title), h('p', { class: 'meta' }, h('span', { class: 'badge' }, sourceLabel(item.language))));
    editor?.load(item);
    renderTyping();
  }

  function renderTyping(): void {
    editor?.render();
    renderProgress();
  }

  async function snippetDone(): Promise<void> {
    const session = editor?.session;
    if (!exam || exam.phase !== 'running' || !session || !item || snippetSaved) return;
    snippetSaved = true;
    const now = performance.now();
    const res = typingResult(session, item, now, { examId });
    const s = session.snapshot();
    exam = addTypingItem(exam, { itemId: item.id, finished: true, typedChars: s.target.length, chars: s.target.length, totalKeystrokes: s.totalKeystrokes, correctKeystrokes: s.correctKeystrokes, durationMs: res.durationMs });
    rows.push(rowOf(item, res, true, s.target.length));
    nextSnippet();
    if (!(await repository().saveSession(res))) saveFailed = true;
  }

  function rowOf(it: TypingItem, res: Pick<TypingSessionResult, 'accuracy' | 'wpm' | 'chars'>, finished: boolean, typedChars: number): TypingRow {
    return { title: it.title, language: it.language, finished, accuracy: res.accuracy, wpm: res.wpm, typedChars, chars: res.chars };
  }

  function startShortcuts(): void {
    drill = createShortcutDrill({
      ide,
      pool: () => shortcuts,
      modeFor: lessonMode,
      heading: `Examen : ${SHORTCUT_EXAM_LENGTH} raccourcis ${IDE_LABELS[ide]}`,
      autoNextOnMistakeMs: MISTAKE_PAUSE_MS,
      onAnswer: (attempt) => {
        attempts.push(attempt);
        if (exam) exam = addShortcutAnswer(exam, { shortcutId: attempt.shortcutId, correct: attempt.correct, timeMs: attempt.timeMs }, clock());
        renderProgress();
        return null;
      },
      // The exam saves and shows its own result (see end()).
      onFinish: async () => null,
      // "Arrêter" of the drill: the drill is already stopped, no confirmation.
      onQuit: () => quit(false),
    });
    append(work, drill.element);
    drill.start(asked);
    renderProgress();
  }

  function renderProgress(): void {
    if (!exam) return;
    if (exam.kind === 'shortcuts') {
      progress.textContent = `${attempts.length} réponse${attempts.length > 1 ? 's' : ''} sur ${exam.planned}, ${attempts.filter((a) => a.correct).length} juste${attempts.filter((a) => a.correct).length > 1 ? 's' : ''}`;
      return;
    }
    const done = exam.typing.length;
    const s = editor?.session?.snapshot();
    const pct = s ? Math.round((s.correctLength / s.target.length) * 100) : 0;
    progress.textContent = `${done} ${kind === 'code' ? 'extrait' : 'commande'}${done > 1 ? 's' : ''} terminé${kind === 'code' ? '' : 'e'}${done > 1 ? 's' : ''}, en cours : ${pct} %`;
  }

  function renderClock(): void {
    if (!exam) return;
    const left = remainingMs(exam, clock());
    const text = formatCountdown(left);
    if (countdown.textContent !== text) countdown.textContent = text;
    timeBar.style.width = `${(left / exam.durationMs) * 100}%`;
    run.classList.toggle('last-seconds', left <= 30_000);
    const due = dueAnnouncement(left, lastAnnounced, exam.durationMs);
    if (due !== null) {
      lastAnnounced = due;
      announcer.textContent = spokenRemaining(due);
    }
  }

  function onTick(): void {
    if (!exam) return;
    exam = tick(exam, clock());
    renderClock();
    if (exam.phase === 'finished') void end();
  }

  function quit(confirmFirst = true): void {
    if (!exam || exam.phase !== 'running') return;
    if (confirmFirst && !window.confirm('Abandonner l\'examen ? Il sera compté comme échoué.')) {
      editor?.focus();
      return;
    }
    exam = finishExam(exam, clock(), 'quit');
    void end();
  }

  /** Time up, every question answered, or given up: saves what is left and shows the verdict. */
  async function end(): Promise<void> {
    if (!exam || ended) return;
    ended = true;
    window.clearInterval(timer);
    if (exam.kind === 'shortcuts') {
      drill?.stop();
      if (attempts.length) {
        const ok = await repository().saveSession({ kind: 'shortcuts', id: newSessionId(), date: new Date().toISOString(), ide, mode: 'mixed', attempts, examId });
        if (!ok) saveFailed = true;
      }
    } else {
      const session = editor?.session;
      // The snippet cut by the time counts in the accuracy, but is not saved (it would look like a slow run).
      if (session && item && !session.finished && session.snapshot().totalKeystrokes > 0) {
        const s = session.snapshot();
        exam = addTypingItem(exam, { itemId: item.id, finished: false, typedChars: s.correctLength, chars: s.target.length, totalKeystrokes: s.totalKeystrokes, correctKeystrokes: s.correctKeystrokes, durationMs: Math.round(session.elapsedMs(performance.now())) });
        rows.push(rowOf(item, { accuracy: session.accuracy(), wpm: session.wpm(performance.now()), chars: s.target.length }, false, s.correctLength));
      }
      editor?.destroy();
      editor = null;
    }
    run.hidden = true;
    showResult();
  }

  // ----- result -----
  function showResult(): void {
    if (!exam) return;
    const v = examVerdict(exam);
    const why = exam.end === 'time' ? 'Temps écoulé.' : exam.end === 'completed' ? `Les ${exam.planned} questions sont faites.` : 'Examen abandonné.';
    const passed = v.passed && exam.end !== 'quit';
    const title = h('h2', { tabindex: '-1' }, passed ? 'Examen réussi' : 'Examen échoué');
    clear(result);
    result.className = `result exam-result ${passed ? 'record' : 'failed'}`;
    result.hidden = false;
    append(
      result,
      title,
      h('p', {}, `${why} ${KIND_LABELS[exam.kind]}, ${minutes} minutes. Seuil : ${Math.round(v.threshold * 100)} % ${exam.kind === 'shortcuts' ? 'de bonnes réponses' : 'de précision'}.`),
      exam.kind === 'shortcuts'
        ? h(
            'div',
            { class: 'result-grid' },
            h('div', {}, h('strong', {}, `${v.done} / ${v.total}`), h('span', {}, 'bonnes réponses')),
            h('div', {}, h('strong', {}, formatPercent(v.score)), h('span', {}, `réussite (seuil ${Math.round(v.threshold * 100)} %)`)),
            h('div', {}, h('strong', {}, formatSeconds(elapsed())), h('span', {}, 'temps utilisé')),
          )
        : h(
            'div',
            { class: 'result-grid' },
            h('div', {}, h('strong', {}, v.total ? formatPercent(v.score) : '–'), h('span', {}, `précision (seuil ${Math.round(v.threshold * 100)} %)`)),
            h('div', {}, h('strong', {}, String(Math.round(v.wpm))), h('span', {}, 'mots par minute')),
            h('div', {}, h('strong', {}, String(v.done)), h('span', {}, `${kind === 'code' ? 'extraits terminés' : 'commandes terminées'}`)),
          ),
      detail(),
      saveFailed ? h('p', { class: 'save-error' }, SAVE_FAILED_MESSAGE) : null,
      h(
        'div',
        { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn-ink', onclick: () => void begin() }, 'Rejouer'),
        h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: backToSetup }, 'Réglages'),
        h('a', { class: 'btn btn-outline-ink', href: '#/stats' }, 'Statistiques'),
      ),
    );
    title.focus({ preventScroll: false });
  }

  function elapsed(): number {
    return exam && exam.startedAt !== null && exam.endedAt !== null ? exam.endedAt - exam.startedAt : 0;
  }

  function detail(): HTMLElement {
    if (!exam) return h('p', {});
    if (exam.kind === 'shortcuts') {
      const byId = new Map(attempts.map((a) => [a.shortcutId, a]));
      return tableWrap(
        dataTableWith(
          { caption: 'Détail par question' },
          h('tr', {}, h('th', {}, 'N°'), h('th', {}, 'Action'), h('th', {}, 'Raccourci'), h('th', {}, 'Réponse'), h('th', { class: 'num' }, 'Temps')),
          ...asked.map((s, i) => {
            const a = byId.get(s.id);
            return h(
              'tr',
              {},
              h('td', {}, String(i + 1)),
              h('td', {}, s.action),
              h('td', {}, shortcutView(s)),
              h('td', { class: a ? (a.correct ? 'ok' : 'bad') : '' }, a ? (a.correct ? 'Juste' : 'Fausse') : 'Sans réponse'),
              h('td', { class: 'num' }, a ? formatSeconds(a.timeMs) : '–'),
            );
          }),
        ),
        'table-wrap section',
      );
    }
    if (rows.length === 0) return h('p', { class: 'empty' }, 'Aucune frappe pendant l\'examen.');
    return tableWrap(
      dataTableWith(
        { caption: `Détail par ${kind === 'code' ? 'extrait' : 'commande'}` },
        h('tr', {}, h('th', {}, 'N°'), h('th', {}, kind === 'code' ? 'Extrait' : 'Commande'), h('th', {}, 'Langage'), h('th', { class: 'num' }, 'Précision'), h('th', { class: 'num' }, 'Mots/min'), h('th', {}, 'État')),
        ...rows.map((r, i) =>
          h(
            'tr',
            {},
            h('td', {}, String(i + 1)),
            h('td', {}, r.title),
            h('td', {}, sourceLabel(r.language)),
            h('td', { class: 'num' }, formatPercent(r.accuracy)),
            h('td', { class: 'num' }, String(Math.round(r.wpm))),
            h('td', {}, r.finished ? 'terminé' : `inachevé (${r.typedChars} / ${r.chars} caractères)`),
          ),
        ),
      ),
      'table-wrap section',
    );
  }

  function stopRun(): void {
    window.clearInterval(timer);
    drill?.destroy();
    drill = null;
    editor?.destroy();
    editor = null;
    exam = null;
  }

  function backToSetup(): void {
    stopRun();
    result.hidden = true;
    run.hidden = true;
    setup.hidden = false;
    void renderSetup();
  }

  void renderSetup();

  return () => {
    // Leaving the page ends the exam without a verdict; the runs already finished stay saved.
    stopRun();
  };
}
