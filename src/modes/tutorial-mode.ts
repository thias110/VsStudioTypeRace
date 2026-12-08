// Tutorials: a learning path of short lessons per IDE. Each lesson explains a few
// related shortcuts, then drills them (pressed for real when the browser allows it).
import { IDES } from '../data/schema.ts';
import type { Ide, Shortcut, Tutorial } from '../data/schema.ts';
import { shuffle } from '../engine/session.ts';
import { PASS_RATE, lessonShortcuts, lessonStatus, modeFor, nextLesson } from '../engine/tutorial.ts';
import type { LessonRun, LessonStatus } from '../engine/tutorial.ts';
import { newSessionId, repository } from '../storage/repository.ts';
import type { ShortcutSessionResult } from '../storage/repository.ts';
import { append, clear, dataTableWith, formatPercent, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { IDE_LABELS, SAVE_FAILED_MESSAGE } from '../ui/labels.ts';
import { shortcutView } from './recognition-mode.ts';
import { createShortcutDrill } from './shortcut-drill.ts';
import type { DrillAction } from './shortcut-drill.ts';
import { segmented } from './shortcut-mode.ts';

/** `params`: `ide` and `lesson` open a lesson directly (from the statistics). */
export function renderTutorialMode(root: HTMLElement, params?: URLSearchParams): Cleanup {
  const askedIde = params?.get('ide');
  let ide: Ide = (IDES as readonly string[]).includes(askedIde ?? '') ? (askedIde as Ide) : 'vscode';
  let askedLesson = params?.get('lesson') ?? null;
  let tutorials: Tutorial[] = [];
  let shortcuts: Shortcut[] = [];
  let runs: LessonRun[] = [];
  let lesson: Tutorial | null = null;
  /** True while re-drilling only the shortcuts missed in the last exercise of the lesson. */
  let reviewing = false;

  const view = h('div', {});
  const drill = createShortcutDrill({
    get ide() {
      return ide;
    },
    get heading() {
      if (!lesson) return undefined;
      return `Leçon ${lesson.order} : ${lesson.title}${reviewing ? ', révision des erreurs' : ''}`;
    },
    pool: () => shortcuts,
    modeFor,
    shareContext: () => (lesson ? `leçon ${lesson.order} : ${lesson.title}${reviewing ? ', révision des erreurs' : ''}` : 'tutoriel'),
    onFinish: async (attempts, queue) => {
      const done = lesson!;
      const review = reviewing;
      reviewing = false;
      // A review only holds the missed shortcuts: saved without tutorialId so it never counts
      // toward passing the lesson (it still feeds the statistics and the weak points).
      const result: ShortcutSessionResult = {
        kind: 'shortcuts',
        id: newSessionId(),
        date: new Date().toISOString(),
        ide,
        mode: 'mixed',
        attempts,
        ...(review ? {} : { tutorialId: done.id }),
      };
      const saved = await repository().saveSession(result);
      if (!review) runs = [...runs, result];
      const missedIds = new Set(attempts.filter((a) => !a.correct).map((a) => a.shortcutId));
      const missed = queue.filter((s) => missedIds.has(s.id));
      const passed = lessonStatus(runs, done.id).passed;
      const following = tutorials.find((t) => t.order > done.order) ?? null;
      const actions: DrillAction[] = [];
      if (missed.length) actions.push({ label: `Revoir mes erreurs (${missed.length})`, onClick: () => reviewMistakes(done, missed), primary: !(passed && following) });
      if (passed && following) actions.push({ label: `Leçon suivante : ${following.title}`, onClick: () => openLesson(following), primary: true });
      actions.push({ label: 'Refaire l\'exercice', onClick: () => practise(done), primary: !missed.length && (!passed || !following) });
      actions.push({ label: 'Revoir la leçon', onClick: () => openLesson(done) });
      actions.push({ label: 'Toutes les leçons', onClick: showList });
      return { actions, warning: saved ? undefined : SAVE_FAILED_MESSAGE };
    },
    onQuit: () => openLesson(lesson!),
  });

  clear(root);
  append(
    root,
    h(
      'header',
      { class: 'mode-header' },
      h('h1', {}, 'Tutoriels'),
      h('p', { class: 'intro' }, 'Un parcours de leçons courtes : chaque leçon explique quelques raccourcis qui vont ensemble, puis tu les pratiques tout de suite.'),
    ),
    view,
    drill.element,
  );

  async function load(): Promise<void> {
    const repo = repository();
    [tutorials, shortcuts] = await Promise.all([repo.listTutorials(ide), repo.listShortcuts(ide)]);
    runs = (await repo.listSessions()).filter((s): s is ShortcutSessionResult => s.kind === 'shortcuts' && s.tutorialId !== undefined);
    const asked = tutorials.find((t) => t.id === askedLesson);
    askedLesson = null;
    if (asked) openLesson(asked);
    else showList();
  }

  function statusBadge(st: LessonStatus): HTMLElement {
    if (st.passed) return h('span', { class: 'badge ok' }, `Réussie (${formatPercent(st.bestRate!)})`);
    if (st.bestRate !== null) return h('span', { class: 'badge warn' }, `Meilleur : ${formatPercent(st.bestRate)}`);
    return h('span', { class: 'badge' }, 'À faire');
  }

  function showList(): void {
    drill.stop();
    reviewing = false;
    lesson = null;
    view.hidden = false;
    const passedCount = tutorials.filter((t) => lessonStatus(runs, t.id).passed).length;
    const upcoming = nextLesson(tutorials, runs);
    clear(view);
    append(
      view,
      h('div', { class: 'toolbar' }, segmented(IDES.map((i) => [i, IDE_LABELS[i]] as [Ide, string]), ide, (v) => { ide = v; void load(); })),
      h(
        'p',
        { class: 'note' },
        `${passedCount} / ${tutorials.length} leçons réussies (${formatPercent(PASS_RATE)} de bonnes réponses dans un exercice). `,
        'Les raccourcis que le navigateur bloque se pratiquent en choisissant la bonne combinaison parmi 4.',
      ),
      upcoming
        ? h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'btn btn-ink', onclick: () => openLesson(upcoming) }, `${passedCount ? 'Continuer' : 'Commencer'} : leçon ${upcoming.order}, ${upcoming.title}`))
        : tutorials.length
          ? h('p', {}, 'Parcours terminé. Entraîne-toi maintenant dans l\'onglet ', h('a', { href: '#/shortcuts' }, 'Raccourcis'), '.')
          : null,
      h(
        'div',
        { class: 'lessons' },
        ...tutorials.map((t) =>
          h(
            'button',
            { type: 'button', class: 'lesson-card', onclick: () => openLesson(t) },
            h('span', { class: 'lesson-num' }, String(t.order)),
            h('span', { class: 'lesson-body' }, h('strong', {}, t.title), h('span', { class: 'note' }, t.goal)),
            statusBadge(lessonStatus(runs, t.id)),
          ),
        ),
      ),
    );
    window.scrollTo({ top: 0 });
  }

  function openLesson(t: Tutorial): void {
    drill.stop();
    reviewing = false;
    lesson = t;
    view.hidden = false;
    const byId = new Map(shortcuts.map((s) => [s.id, s]));
    const items = lessonShortcuts(t, shortcuts);
    clear(view);
    append(
      view,
      h(
        'div',
        { class: 'toolbar' },
        h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: showList }, 'Toutes les leçons'),
        h('button', { type: 'button', class: 'btn btn-ink', disabled: items.length === 0, onclick: () => practise(t) }, `S'entraîner (${items.length} raccourcis)`),
      ),
      h('h2', {}, `Leçon ${t.order} : ${t.title}`),
      h('p', { class: 'intro' }, t.goal),
      tableWrap(
        dataTableWith(
          { class: 'lesson-steps' },
          h('tr', {}, h('th', {}, 'Raccourci'), h('th', {}, 'Action'), h('th', {}, 'Quand l\'utiliser')),
          ...t.steps.map((step) => {
            const s = byId.get(step.shortcut);
            if (!s) return null;
            return h(
              'tr',
              {},
              h('td', {}, shortcutView(s)),
              h('td', {}, s.action, modeFor(s) === 'recognition' ? h('span', { class: 'badge', title: 'Bloqué par le navigateur ou dépendant du clavier suisse : pratiqué en choisissant parmi 4.' }, 'reconnaissance') : null),
              h('td', {}, step.tip),
            );
          }),
        ),
      ),
      t.tips?.length ? h('div', { class: 'section' }, h('h3', {}, 'Astuces'), h('ul', {}, ...t.tips.map((tip) => h('li', {}, tip)))) : null,
      h('p', { class: 'note' }, 'Source : ', h('a', { href: t.source, target: '_blank', rel: 'noreferrer' }, 'documentation officielle')),
      h(
        'div',
        { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn-ink', disabled: items.length === 0, onclick: () => practise(t) }, `S'entraîner (${items.length} raccourcis)`),
        statusBadge(lessonStatus(runs, t.id)),
      ),
    );
    window.scrollTo({ top: 0 });
  }

  function reviewMistakes(t: Tutorial, missed: Shortcut[]): void {
    lesson = t;
    reviewing = true;
    view.hidden = true;
    drill.start(shuffle(missed));
  }

  function practise(t: Tutorial): void {
    lesson = t;
    reviewing = false;
    const queue = shuffle(lessonShortcuts(t, shortcuts));
    if (queue.length === 0) return;
    view.hidden = true;
    drill.start(queue);
  }

  void load();

  return () => drill.destroy();
}
