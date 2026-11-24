import { describe, expect, it } from 'vitest';
import { comboFromEvent, producesText, sameCombo } from '../src/engine/keys.ts';
import type { KeyEventLike } from '../src/engine/keys.ts';

function ev(key: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return { key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods };
}

describe('comboFromEvent', () => {
  it('orders modifiers Ctrl, Shift, Alt and uppercases letters', () => {
    expect(comboFromEvent(ev('P', 'KeyP', { ctrlKey: true, shiftKey: true }))).toEqual(['Ctrl', 'Shift', 'P']);
    expect(comboFromEvent(ev('f', 'KeyF', { shiftKey: true, altKey: true }))).toEqual(['Shift', 'Alt', 'F']);
  });

  it('reads letters by label, so Ctrl+Z is the key marked Z on QWERTZ', () => {
    // On a Swiss keyboard the Z key sits where Y is on QWERTY (code KeyY).
    expect(comboFromEvent(ev('z', 'KeyY', { ctrlKey: true }))).toEqual(['Ctrl', 'Z']);
  });

  it('reads digits by position (Ctrl+Shift+1 gives "+" on a Swiss keyboard)', () => {
    expect(comboFromEvent(ev('1', 'Digit1', { ctrlKey: true }))).toEqual(['Ctrl', '1']);
    expect(comboFromEvent(ev('+', 'Digit1', { ctrlKey: true, shiftKey: true }))).toEqual(['Ctrl', 'Shift', '1']);
  });

  it('names arrows, function and editing keys like the data files', () => {
    expect(comboFromEvent(ev('ArrowDown', 'ArrowDown', { shiftKey: true, altKey: true }))).toEqual(['Shift', 'Alt', 'ArrowDown']);
    expect(comboFromEvent(ev('F12', 'F12', { altKey: true }))).toEqual(['Alt', 'F12']);
    expect(comboFromEvent(ev(' ', 'Space', { ctrlKey: true }))).toEqual(['Ctrl', 'Space']);
    expect(comboFromEvent(ev('Enter', 'Enter', { ctrlKey: true, shiftKey: true }))).toEqual(['Ctrl', 'Shift', 'Enter']);
    expect(comboFromEvent(ev('PageDown', 'PageDown', { altKey: true }))).toEqual(['Alt', 'PageDown']);
  });

  it('reads symbol keys by US position', () => {
    expect(comboFromEvent(ev('_', 'Minus', { ctrlKey: true, shiftKey: true }))).toEqual(['Ctrl', 'Shift', '-']);
    expect(comboFromEvent(ev('.', 'Period', { ctrlKey: true }))).toEqual(['Ctrl', '.']);
  });

  it('falls back to the physical key when Ctrl+Alt produces an AltGr character', () => {
    expect(comboFromEvent(ev('€', 'KeyE', { ctrlKey: true, altKey: true }))).toEqual(['Ctrl', 'Alt', 'E']);
  });

  // Windows reports Ctrl+Alt as AltGr on layouts that have one (Swiss French): Chromium then
  // sets getModifierState('AltGraph') for a real Ctrl+Alt shortcut too.
  describe('Ctrl+Alt shortcuts when the browser also reports AltGraph', () => {
    const ctrlAltGr = { ctrlKey: true, altKey: true, altGraph: true };

    it('recognizes Ctrl+Alt+letter whatever character the layout produces', () => {
      expect(comboFromEvent(ev('p', 'KeyP', ctrlAltGr))).toEqual(['Ctrl', 'Alt', 'P']);
      expect(comboFromEvent(ev('¶', 'KeyP', ctrlAltGr))).toEqual(['Ctrl', 'Alt', 'P']);
      expect(comboFromEvent(ev('Dead', 'KeyP', ctrlAltGr))).toEqual(['Ctrl', 'Alt', 'P']);
    });

    it('recognizes the Visual Studio Ctrl+Alt+letter shortcuts of the catalog', () => {
      for (const letter of ['P', 'L', 'O', 'X', 'J']) {
        expect(comboFromEvent(ev(letter.toLowerCase(), `Key${letter}`, ctrlAltGr))).toEqual(['Ctrl', 'Alt', letter]);
      }
    });

    it('recognizes Ctrl+Alt+arrow', () => {
      expect(comboFromEvent(ev('ArrowDown', 'ArrowDown', ctrlAltGr))).toEqual(['Ctrl', 'Alt', 'ArrowDown']);
      expect(comboFromEvent(ev('ArrowUp', 'ArrowUp', ctrlAltGr))).toEqual(['Ctrl', 'Alt', 'ArrowUp']);
    });

    it('still ignores AltGr text: AltGr alone, digit and symbol keys', () => {
      // AltGr+E (euro) reported as AltGraph without Ctrl/Alt: text, not a shortcut.
      expect(comboFromEvent(ev('€', 'KeyE', { altGraph: true }))).toBeNull();
      // AltGr+2 gives "@" on a Swiss keyboard.
      expect(comboFromEvent(ev('@', 'Digit2', ctrlAltGr))).toBeNull();
    });
  });

  it('ignores a lone modifier, AltGr text and the Windows key', () => {
    expect(comboFromEvent(ev('Control', 'ControlLeft', { ctrlKey: true }))).toBeNull();
    expect(comboFromEvent(ev('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull();
    expect(comboFromEvent(ev('{', 'Quote', { ctrlKey: true, altKey: true, altGraph: true }))).toBeNull();
    expect(comboFromEvent(ev('e', 'KeyE', { metaKey: true }))).toBeNull();
    expect(comboFromEvent(ev('Dead', 'Equal'))).toBeNull();
  });
});

describe('sameCombo', () => {
  it('compares keys in order', () => {
    expect(sameCombo(['Ctrl', 'K'], ['Ctrl', 'K'])).toBe(true);
    expect(sameCombo(['Ctrl', 'K'], ['Ctrl', 'Shift', 'K'])).toBe(false);
    expect(sameCombo(['Ctrl', 'K'], ['Ctrl', 'C'])).toBe(false);
  });
});

describe('producesText', () => {
  it('accepts characters and dead keys (Swiss French ^ ` ~ ¨ ´)', () => {
    for (const k of ['a', 'é', '{', ' ', 'Dead']) expect(producesText(k), k).toBe(true);
  });

  it('rejects named keys', () => {
    for (const k of ['Enter', 'Shift', 'AltGraph', 'Tab', 'F5', 'ArrowLeft']) expect(producesText(k), k).toBe(false);
  });

  it('never turns a dead key into a shortcut step', () => {
    expect(comboFromEvent(ev('Dead', 'Equal'))).toBeNull();
  });
});
