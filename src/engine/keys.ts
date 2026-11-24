// Turns a keyboard event into a combination in the data format: ["Ctrl", "Shift", "P"].
// Pure function of the event fields, so it can be unit-tested without a browser.

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  /** True when AltGr is held (Windows reports AltGr as Ctrl+Alt). */
  altGraph?: boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS', 'CapsLock', 'Dead']);

const NAMED: Record<string, string> = {
  ' ': 'Space',
  Spacebar: 'Space',
  Esc: 'Escape',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Del: 'Delete',
};

const NAMED_KEEP = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'Tab', 'Backspace',
  'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Insert',
]);

/**
 * Symbol keys are read by physical position (US names), because with Shift or AltGr
 * the produced character changes. Shortcuts using them are layout-dependent and only
 * offered in recognition mode until the Swiss French key is confirmed.
 */
const SYMBOL_BY_CODE: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  IntlBackslash: '\\',
};

function mainKey(e: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  if (NAMED[e.key]) return NAMED[e.key];
  if (NAMED_KEEP.has(e.key)) return e.key;
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return e.key;
  // Digits by position: the top row gives digits on QWERTY and QWERTZ alike.
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (digit) return digit[1];
  // Letters by label: Ctrl+Z is the key marked Z, even though QWERTZ swaps Y and Z.
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();
  if (SYMBOL_BY_CODE[e.code]) return SYMBOL_BY_CODE[e.code];
  // Ctrl+Alt+letter can produce an AltGr character (e.g. Ctrl+Alt+E gives the euro sign):
  // fall back to the physical key.
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1];
  return null;
}

/** Keys that never produce text, even with AltGr. */
function isNamedKey(key: string): boolean {
  return Boolean(NAMED[key]) || NAMED_KEEP.has(key) || /^F([1-9]|1[0-2])$/.test(key);
}

/**
 * Ctrl+Alt+letter key, whatever the layout produced (letter, AltGr character, dead key):
 * the letter by label when the key gives one, else the physical key.
 */
function ctrlAltLetter(e: KeyEventLike): string | null {
  if (!e.ctrlKey || !e.altKey) return null;
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (!letter) return null;
  return /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : letter[1];
}

/**
 * AltGr: on Windows the browser cannot tell AltGr from Ctrl+Alt (AltGr is sent as Ctrl+Alt,
 * and a real Ctrl+Alt on a layout with AltGr also sets the AltGraph state). So with AltGraph:
 * - without Ctrl and Alt reported, it is AltGr alone: text, ignored;
 * - Ctrl+Alt on a letter key or a named key (arrows, F1-F12…) is read as a shortcut: the
 *   catalog has Ctrl+Alt+P/L/O/X/J and Ctrl+Alt+arrows, and no AltGr text is typed here;
 * - Ctrl+Alt on a digit or symbol key ("@", "{", "#"…) stays AltGr text, ignored.
 */
function altGraphMainKey(e: KeyEventLike): string | null {
  if (!e.ctrlKey || !e.altKey) return null;
  if (isNamedKey(e.key)) return mainKey(e);
  return ctrlAltLetter(e);
}

/** Returns the normalized combination, or null for a lone modifier, AltGr text or the Windows key. */
export function comboFromEvent(e: KeyEventLike): string[] | null {
  if (e.metaKey) return null;
  const main = e.altGraph ? altGraphMainKey(e) : (ctrlAltLetter(e) ?? mainKey(e));
  if (main === null) return null;
  const combo: string[] = [];
  if (e.ctrlKey) combo.push('Ctrl');
  if (e.shiftKey) combo.push('Shift');
  if (e.altKey) combo.push('Alt');
  combo.push(main);
  return combo;
}

/**
 * True when a key event produces (or starts) text: one character, or a dead key. On the Swiss
 * French layout ^ ` ~ ¨ ´ are dead keys: keydown reports "Dead" and the character only comes
 * with the next key, through the input event. Such a key must reach the typing field, not be
 * dropped as a named key.
 */
export function producesText(key: string): boolean {
  return key === 'Dead' || [...key].length === 1;
}

export function sameCombo(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/** Labels shown on screen, closer to what is printed on the keys. */
const LABELS: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Espace',
  Escape: 'Échap',
  Enter: 'Entrée',
  Backspace: 'Retour arrière',
  Delete: 'Suppr',
  Insert: 'Inser',
  PageUp: 'Page préc.',
  PageDown: 'Page suiv.',
  Home: 'Début',
  End: 'Fin',
  Shift: 'Maj',
};

export function keyLabel(key: string): string {
  return LABELS[key] ?? key;
}
