// Browser side of the Keyboard Lock option (see src/engine/keyboard-lock.ts): full screen first
// (the lock only works in JavaScript-initiated full screen), then navigator.keyboard.lock() on
// a few keys. Leaving full screen, the session or the page releases everything.
import { lockKeyCodes, lockSupport } from '../engine/keyboard-lock.ts';
import type { LockStatus, LockSupport } from '../engine/keyboard-lock.ts';

/** navigator.keyboard is not in the DOM typings of every TypeScript version: describe what is used. */
interface KeyboardLockApi {
  lock(codes?: string[]): Promise<void>;
  unlock(): void;
}

function lockApi(): KeyboardLockApi | null {
  const k = (navigator as Navigator & { keyboard?: Partial<KeyboardLockApi> }).keyboard;
  return k && typeof k.lock === 'function' && typeof k.unlock === 'function' ? (k as KeyboardLockApi) : null;
}

export function detectLockSupport(): LockSupport {
  return lockSupport({ keyboardLock: lockApi() !== null, fullscreenEnabled: document.fullscreenEnabled === true });
}

export interface KeyboardLock {
  readonly active: boolean;
  /** Full screen + lock. Call it from a click (user gesture). Resolves to false on refusal. */
  acquire(): Promise<boolean>;
  /** Gives the keyboard back and leaves the full screen the lock entered. */
  release(): void;
  /** Same, and stops listening (the screen is left). */
  destroy(): void;
}

/** `onChange`: every change of status (active, refused, released by leaving full screen…). */
export function createKeyboardLock(onChange: (status: LockStatus) => void): KeyboardLock {
  let active = false;
  let ownFullscreen = false;

  function giveBack(): void {
    lockApi()?.unlock();
    if (ownFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    ownFullscreen = false;
  }

  function onFullscreenChange(): void {
    if (document.fullscreenElement || !active) return;
    // Escape, F11 or the browser left full screen: the lock is gone with it.
    active = false;
    ownFullscreen = false;
    lockApi()?.unlock();
    onChange('released');
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);

  return {
    get active() {
      return active;
    },
    async acquire() {
      const api = lockApi();
      const support = detectLockSupport();
      if (!api || support !== 'supported') {
        onChange(support);
        return false;
      }
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          ownFullscreen = true;
        }
        await api.lock(lockKeyCodes());
        // The promise also resolves outside full screen (the lock then waits): check it really holds.
        if (!document.fullscreenElement) throw new Error('not in full screen');
        active = true;
        onChange('active');
        return true;
      } catch {
        active = false;
        giveBack();
        onChange('refused');
        return false;
      }
    },
    release() {
      const was = active;
      active = false;
      giveBack();
      if (was) onChange('off');
    },
    destroy() {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      active = false;
      giveBack();
    },
  };
}
