import { describe, expect, it } from 'vitest';
import { validateTutorial } from '../src/data/schema.ts';
import type { Shortcut, Tutorial } from '../src/data/schema.ts';
import { lessonShortcuts, lessonStatus, modeFor, nextLesson } from '../src/engine/tutorial.ts';

function shortcut(id: string, keys: string[], browserCapturable = true): Shortcut {
  return {
    id,
    ide: 'vscode',
    os: 'windows',
    keys,
    action: id,
    category: 'édition',
    difficulty: 1,
    browserCapturable,
    source: 'https://code.visualstudio.com/docs/reference/default-keybindings',
  };
}

const copy = shortcut('vscode-copy-line', ['Ctrl', 'C']);
const comment = shortcut('vscode-toggle-line-comment', ['Ctrl', '/']);
const close = shortcut('vscode-close-editor', ['Ctrl', 'W'], false);

const tutorial: Tutorial = {
  id: 'vscode-tuto-lignes',
  ide: 'vscode',
  order: 1,
  title: 'Lignes',
  goal: 'Manipuler des lignes.',
  steps: [
    { shortcut: 'vscode-copy-line', tip: 'Copie la ligne.' },
    { shortcut: 'vscode-toggle-line-comment', tip: 'Commente.' },
  ],
  source: 'https://code.visualstudio.com/docs/editing/codebasics',
};
const ids = new Set([copy.id, comment.id, close.id]);

describe('validateTutorial', () => {
  it('accepts a valid lesson', () => {
    expect(validateTutorial(tutorial, 'vscode', ids)).toEqual([]);
  });

  it('rejects an unknown or repeated shortcut', () => {
    const unknown = { ...tutorial, steps: [...tutorial.steps, { shortcut: 'vscode-nope', tip: 'x' }] };
    expect(validateTutorial(unknown, 'vscode', ids).join()).toMatch(/inconnu/);
    const repeated = { ...tutorial, steps: [...tutorial.steps, { shortcut: 'vscode-copy-line', tip: 'x' }] };
    expect(validateTutorial(repeated, 'vscode', ids).join()).toMatch(/déjà/);
  });

  it('rejects a bad prefix, a single step and an unofficial source', () => {
    expect(validateTutorial({ ...tutorial, id: 'tuto-lignes' }, 'vscode', ids).join()).toMatch(/préfixe/);
    expect(validateTutorial({ ...tutorial, steps: tutorial.steps.slice(0, 1) }, 'vscode', ids).join()).toMatch(/étapes/);
    expect(validateTutorial({ ...tutorial, source: 'https://example.com' }, 'vscode', ids).join()).toMatch(/source/);
  });
});

describe('tutorial engine', () => {
  it('drills capturable US-layout-safe shortcuts for real, the others in recognition', () => {
    expect(modeFor(copy)).toBe('real');
    expect(modeFor(comment)).toBe('recognition'); // symbol key, Swiss layout not confirmed
    expect(modeFor(close)).toBe('recognition'); // reserved by the browser
  });

  it('keeps the lesson order and skips missing shortcuts', () => {
    const withMissing = { ...tutorial, steps: [...tutorial.steps, { shortcut: 'vscode-gone', tip: 'x' }] };
    expect(lessonShortcuts(withMissing, [comment, copy]).map((s) => s.id)).toEqual([copy.id, comment.id]);
  });

  it('passes a lesson at 80 % on its best run', () => {
    const run = (tutorialId: string, results: boolean[]) => ({ tutorialId, attempts: results.map((correct) => ({ correct })) });
    expect(lessonStatus([], tutorial.id)).toEqual({ runs: 0, bestRate: null, passed: false });
    const runs = [run(tutorial.id, [true, false, false]), run(tutorial.id, [true, true, true, true, false]), run('other', [true])];
    expect(lessonStatus(runs, tutorial.id)).toEqual({ runs: 2, bestRate: 0.8, passed: true });
  });

  it('suggests the first lesson not passed yet', () => {
    const second = { ...tutorial, id: 'vscode-tuto-b', order: 2 };
    const passed = [{ tutorialId: tutorial.id, attempts: [{ correct: true }] }];
    expect(nextLesson([tutorial, second], passed)?.id).toBe(second.id);
    expect(nextLesson([tutorial], passed)).toBeNull();
  });
});
