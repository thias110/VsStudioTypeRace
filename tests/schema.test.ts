import { describe, expect, it } from 'vitest';
import {
  checkTypingText,
  isLayoutSensitive,
  isReservedByBrowser,
  shortcutToString,
  validateCommand,
  validateQuizCategory,
  validateQuizQuestion,
  validateShortcut,
  validateSnippet,
} from '../src/data/schema.ts';

const shortcut = {
  id: 'vscode-duplicate-line-down',
  ide: 'vscode',
  os: 'windows',
  keys: ['Shift', 'Alt', 'ArrowDown'],
  action: 'Dupliquer la ligne vers le bas',
  category: 'édition',
  difficulty: 1,
  browserCapturable: true,
  source: 'https://code.visualstudio.com/docs/reference/default-keybindings#_basic-editing',
};

describe('validateShortcut', () => {
  it('accepts the example from the brief', () => {
    expect(validateShortcut(shortcut, 'vscode')).toEqual([]);
  });

  it('accepts a chord', () => {
    expect(validateShortcut({ ...shortcut, id: 'vscode-x', keys: ['Ctrl', 'K'], chord: ['Ctrl', 'C'] }, 'vscode')).toEqual([]);
  });

  it('rejects modifiers in the wrong order and unknown keys', () => {
    expect(validateShortcut({ ...shortcut, keys: ['Alt', 'Shift', 'ArrowDown'] }, 'vscode').join()).toMatch(/ordre/);
    expect(validateShortcut({ ...shortcut, keys: ['Ctrl', 'Down'] }, 'vscode').join()).toMatch(/inconnue/);
  });

  it('rejects a source that is not official documentation', () => {
    expect(validateShortcut({ ...shortcut, source: 'https://example.com/blog' }, 'vscode').join()).toMatch(/source/);
  });

  it('forces browserCapturable to match the reserved list, both ways', () => {
    const reserved = { ...shortcut, id: 'vscode-close', keys: ['Ctrl', 'W'] };
    expect(validateShortcut(reserved, 'vscode').join()).toMatch(/false/);
    expect(validateShortcut({ ...reserved, browserCapturable: false }, 'vscode')).toEqual([]);
    expect(validateShortcut({ ...shortcut, browserCapturable: false }, 'vscode').join()).toMatch(/true/);
  });

  it('rejects unknown fields and wrong IDE', () => {
    expect(validateShortcut({ ...shortcut, extra: 1 }, 'vscode').join()).toMatch(/inconnu/);
    expect(validateShortcut(shortcut, 'visualstudio').length).toBeGreaterThan(0);
  });
});

describe('shortcut helpers', () => {
  it('detects browser-reserved combinations in any step', () => {
    expect(isReservedByBrowser({ keys: ['Ctrl', 'K'], chord: ['Ctrl', 'W'] })).toBe(true);
    expect(isReservedByBrowser({ keys: ['Ctrl', 'K'], chord: ['Ctrl', 'C'] })).toBe(false);
  });

  it('detects layout-dependent symbol keys', () => {
    expect(isLayoutSensitive({ keys: ['Ctrl', '/'] })).toBe(true);
    expect(isLayoutSensitive({ keys: ['Ctrl', 'Shift', 'P'] })).toBe(false);
  });

  it('formats chords with a space', () => {
    expect(shortcutToString({ keys: ['Ctrl', 'K'], chord: ['Ctrl', 'C'] })).toBe('Ctrl+K Ctrl+C');
  });
});

describe('checkTypingText', () => {
  it('accepts clean code', () => {
    expect(checkTypingText('if ($a !== $b) {\n    return [];\n}', 4)).toEqual([]);
  });

  it('flags tabs, trailing spaces, non-ASCII and bad indentation', () => {
    expect(checkTypingText('a\tb', 4).join()).toMatch(/ASCII/);
    expect(checkTypingText('a \nb', 4).join()).toMatch(/fin de ligne/);
    expect(checkTypingText('café', 4).join()).toMatch(/ASCII/);
    expect(checkTypingText('a\n  b', 4).join()).toMatch(/indentation/);
    expect(checkTypingText('a\n  b', 2)).toEqual([]);
  });

  it('allows docblock continuation lines', () => {
    expect(checkTypingText('/**\n * Doc\n */', 4)).toEqual([]);
  });
});

describe('validateSnippet / validateCommand', () => {
  const snippet = { id: 'php-x', language: 'php', title: 'T', difficulty: 1, tags: ['a'], code: '$a = 1;' };

  it('checks that difficulty matches the line count', () => {
    expect(validateSnippet(snippet, 'php')).toEqual([]);
    expect(validateSnippet({ ...snippet, difficulty: 2 }, 'php').join()).toMatch(/difficulty/);
  });

  it('requires an official source for commands', () => {
    const cmd = { id: 'git-x', language: 'git', title: 'T', difficulty: 1, tags: ['a'], code: 'git status', source: 'https://git-scm.com/docs/git-status' };
    expect(validateCommand(cmd, 'git')).toEqual([]);
    expect(validateCommand({ ...cmd, source: 'https://stackoverflow.com/' }, 'git').join()).toMatch(/source/);
  });
});

describe('validateQuizCategory / validateQuizQuestion', () => {
  const cat = { id: 'php', name: 'PHP', group: 'langage', color: '#777BB3', questions: [] };
  const q = { id: 'quiz-php-001', question: 'Concaténer ?', answers: ['.', '+', '&', '..'] };

  it('accepts a valid category and questions', () => {
    expect(validateQuizCategory(cat, 'php')).toEqual([]);
    expect(validateQuizCategory({ ...cat, group: 'cfpt', badge: 'M114' }, 'php')).toEqual([]);
    expect(validateQuizQuestion(q, 'php')).toEqual([]);
    expect(validateQuizQuestion({ ...q, code: '<?php\necho 1;', source: 'https://www.php.net/' }, 'php')).toEqual([]);
    expect(validateQuizQuestion({ id: 'quiz-php-002', question: 'Commande ?', typed: ['git status', 'status'] }, 'php')).toEqual([]);
  });

  it('rejects a bad category', () => {
    expect(validateQuizCategory({ ...cat, id: 'sql' }, 'php')).not.toEqual([]);
    expect(validateQuizCategory({ ...cat, group: 'jeu' }, 'php')).not.toEqual([]);
    expect(validateQuizCategory({ ...cat, color: 'red' }, 'php')).not.toEqual([]);
    expect(validateQuizCategory({ ...cat, extra: 1 }, 'php')).not.toEqual([]);
    expect(validateQuizCategory({ ...cat, questions: {} }, 'php')).not.toEqual([]);
  });

  it('rejects a bad question', () => {
    expect(validateQuizQuestion({ ...q, id: 'php-001' }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ ...q, question: ' ' }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ ...q, answers: ['.'] }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ ...q, answers: ['.', '.'] }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ ...q, typed: ['x'] }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ id: q.id, question: 'x' }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ id: q.id, question: 'x', typed: ['?!'] }, 'php')).not.toEqual([]);
    expect(validateQuizQuestion({ ...q, source: 'http://x' }, 'php')).not.toEqual([]);
  });
});
