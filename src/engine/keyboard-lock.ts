// Keyboard Lock (Chromium, experimental): in full screen, navigator.keyboard.lock() lets the page
// receive some shortcuts the browser normally keeps (Ctrl+W, Ctrl+T, Ctrl+Tab…). Pure: the
// browser side (full screen, lock, release) lives in src/ui/keyboard-lock.ts.
//
// The catalog is not touched: `browserCapturable` keeps saying what a normal page can see. This
// module only says which of the reserved combinations may be pressed for real WHILE a lock is
// held. Combinations kept by the operating system (Alt+Tab, Alt+F4, Ctrl+Shift+Escape) and F11
// (it leaves full screen, which releases the lock) stay in recognition.
import { BROWSER_RESERVED, comboToString, isLayoutSensitive, shortcutSteps } from '../data/schema.ts';
import type { Shortcut } from '../data/schema.ts';
import { canPracticeForReal } from './session.ts';
import type { ShortcutMode } from './session.ts';

/** Reserved combinations handled by the browser itself (not the OS): the lock may hand them to the page. */
export const LOCKABLE_RESERVED: readonly string[] = [
  'Ctrl+N',
  'Ctrl+Shift+N',
  'Ctrl+T',
  'Ctrl+Shift+T',
  'Ctrl+W',
  'Ctrl+F4',
  'Ctrl+Shift+W',
  'Ctrl+Tab',
  'Ctrl+Shift+Tab',
  'Ctrl+PageUp',
  'Ctrl+PageDown',
];

/** True when every step is either free for the page or a reserved combination the lock can capture. */
export function canPracticeWithLock(s: Pick<Shortcut, 'keys' | 'chord'>): boolean {
  if (isLayoutSensitive(s)) return false;
  return shortcutSteps(s).every((step) => {
    const combo = comboToString(step);
    return !BROWSER_RESERVED.includes(combo) || LOCKABLE_RESERVED.includes(combo);
  });
}

/** True for the shortcuts that only become playable for real thanks to the lock. */
export function needsLock(s: Shortcut): boolean {
  return !canPracticeForReal(s) && canPracticeWithLock(s);
}

/** Mode of one question: a shortcut that needs the lock falls back to recognition without it. */
export function practiceMode(s: Shortcut, mode: ShortcutMode, lockActive: boolean): ShortcutMode {
  if (mode === 'real' && needsLock(s) && !lockActive) return 'recognition';
  return mode;
}

/** `KeyboardEvent.code` of a key name of the catalog ("W" → "KeyW", "Tab" → "Tab"). */
export function keyCode(key: string): string {
  if (/^[A-Z]$/.test(key)) return `Key${key}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return key;
}

/**
 * Keys to lock: only the main keys of the lockable combinations (N, T, W, F4, Tab, PageUp,
 * PageDown), never Escape, so a single Escape still leaves full screen (and releases the lock).
 */
export function lockKeyCodes(combos: readonly string[] = LOCKABLE_RESERVED): string[] {
  const codes = combos.map((c) => keyCode(c.split('+').pop()!));
  return [...new Set(codes)].filter((c) => c !== 'Escape');
}

export type LockSupport = 'supported' | 'no-api' | 'no-fullscreen';

/** What the browser offers: the Keyboard Lock API (Chromium) and the Fullscreen API. */
export function lockSupport(env: { keyboardLock: boolean; fullscreenEnabled: boolean }): LockSupport {
  if (!env.keyboardLock) return 'no-api';
  if (!env.fullscreenEnabled) return 'no-fullscreen';
  return 'supported';
}

export type LockStatus = LockSupport | 'off' | 'active' | 'refused' | 'released';

/** French message shown next to the switch. */
export function lockMessage(status: LockStatus): string {
  switch (status) {
    case 'no-api':
      return 'Ce navigateur ne propose pas la capture du clavier (Keyboard Lock, Chrome et Edge seulement) : les raccourcis réservés restent en reconnaissance.';
    case 'no-fullscreen':
      return 'Le plein écran n\'est pas permis ici : la capture du clavier est impossible, les raccourcis réservés restent en reconnaissance.';
    case 'supported':
    case 'off':
      return 'Désactivé : les raccourcis réservés par le navigateur (Ctrl+W, Ctrl+T, Ctrl+Tab…) restent en reconnaissance.';
    case 'active':
      return 'Capture active en plein écran : Ctrl+W, Ctrl+T, Ctrl+Tab… se tapent pour de vrai. Échap quitte le plein écran et rend le clavier au navigateur.';
    case 'refused':
      return 'Capture refusée par le navigateur : les raccourcis réservés repassent en reconnaissance.';
    case 'released':
      return 'Plein écran quitté : le clavier est rendu au navigateur, les raccourcis réservés repassent en reconnaissance.';
  }
}
