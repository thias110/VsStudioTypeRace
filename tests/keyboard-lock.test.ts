import { describe, expect, it } from 'vitest';
import { BROWSER_RESERVED } from '../src/data/schema.ts';
import type { Shortcut } from '../src/data/schema.ts';
import {
  LOCKABLE_RESERVED,
  canPracticeWithLock,
  keyCode,
  lockKeyCodes,
  lockMessage,
  lockSupport,
  needsLock,
  practiceMode,
} from '../src/engine/keyboard-lock.ts';

function sc(keys: string[], browserCapturable: boolean, chord?: string[]): Shortcut {
  return {
    id: `t-${keys.join('-').toLowerCase()}`,
    ide: 'vscode',
    os: 'windows',
    keys,
    ...(chord ? { chord } : {}),
    action: 'Test',
    category: 'édition',
    difficulty: 1,
    browserCapturable,
    source: 'https://code.visualstudio.com/docs/reference/default-keybindings',
  } as Shortcut;
}

const closeEditor = sc(['Ctrl', 'W'], false);
const nextTab = sc(['Ctrl', 'Tab'], false);
const altF4 = sc(['Alt', 'F4'], false);
const fullScreen = sc(['F11'], false);
const free = sc(['Ctrl', 'Shift', 'K'], true);
const chordReserved = sc(['Ctrl', 'K'], false, ['Ctrl', 'W']);
const symbol = sc(['Ctrl', '/'], true);

describe('keyboard lock: what it can capture', () => {
  it('only lists combinations that the catalog already marks as reserved (data untouched)', () => {
    for (const c of LOCKABLE_RESERVED) expect(BROWSER_RESERVED).toContain(c);
    // OS-level combinations and F11 (it leaves full screen) are never promised.
    for (const c of ['Alt+Tab', 'Alt+F4', 'Ctrl+Shift+Escape', 'F11']) expect(LOCKABLE_RESERVED).not.toContain(c);
  });

  it('makes browser shortcuts playable for real, not the OS ones nor layout-dependent keys', () => {
    expect(canPracticeWithLock(closeEditor)).toBe(true);
    expect(canPracticeWithLock(nextTab)).toBe(true);
    expect(canPracticeWithLock(chordReserved)).toBe(true);
    expect(canPracticeWithLock(altF4)).toBe(false);
    expect(canPracticeWithLock(fullScreen)).toBe(false);
    expect(canPracticeWithLock(symbol)).toBe(false);
    expect(canPracticeWithLock(free)).toBe(true);
    expect(needsLock(closeEditor)).toBe(true);
    expect(needsLock(free)).toBe(false);
    expect(needsLock(altF4)).toBe(false);
  });

  it('falls back to recognition when the lock is not held', () => {
    expect(practiceMode(closeEditor, 'real', true)).toBe('real');
    expect(practiceMode(closeEditor, 'real', false)).toBe('recognition');
    expect(practiceMode(free, 'real', false)).toBe('real');
    expect(practiceMode(closeEditor, 'recognition', true)).toBe('recognition');
  });

  it('locks only the needed keys, never Escape', () => {
    expect(keyCode('W')).toBe('KeyW');
    expect(keyCode('1')).toBe('Digit1');
    expect(keyCode('PageUp')).toBe('PageUp');
    expect(lockKeyCodes().sort()).toEqual(['F4', 'KeyN', 'KeyT', 'KeyW', 'PageDown', 'PageUp', 'Tab']);
    expect(lockKeyCodes(['Ctrl+W', 'Escape'])).toEqual(['KeyW']);
  });
});

describe('keyboard lock: support and messages', () => {
  it('detects what the browser offers', () => {
    expect(lockSupport({ keyboardLock: true, fullscreenEnabled: true })).toBe('supported');
    expect(lockSupport({ keyboardLock: false, fullscreenEnabled: true })).toBe('no-api');
    expect(lockSupport({ keyboardLock: true, fullscreenEnabled: false })).toBe('no-fullscreen');
  });

  it('explains every status in French', () => {
    expect(lockMessage('no-api')).toContain('reconnaissance');
    expect(lockMessage('refused')).toContain('refusée');
    expect(lockMessage('released')).toContain('Plein écran quitté');
    expect(lockMessage('active')).toContain('Échap');
    for (const s of ['supported', 'off', 'no-fullscreen'] as const) expect(lockMessage(s).length).toBeGreaterThan(20);
  });
});
