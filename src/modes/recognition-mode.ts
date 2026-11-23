// Recognition mode: for shortcuts the browser cannot capture (Ctrl+W, Ctrl+Tab...)
// or whose Swiss French key is not confirmed yet. The user picks the right
// combination among 4; the keys are never actually pressed.
import { shortcutSteps } from '../data/schema.ts';
import type { Shortcut } from '../data/schema.ts';
import { keyLabel } from '../engine/keys.ts';
import { append, h, kbd } from '../ui/dom.ts';

export function shortcutView(s: Shortcut): HTMLElement {
  const wrap = h('span', { class: 'combo-seq' });
  for (const step of shortcutSteps(s)) append(wrap, kbd(step, keyLabel));
  return wrap;
}

export interface ChoiceButtons {
  element: HTMLElement;
  buttons: HTMLButtonElement[];
  reveal(chosenIndex: number, rightIndex: number): void;
}

export function renderChoices(choices: Shortcut[], onChoose: (index: number) => void): ChoiceButtons {
  const buttons = choices.map((c, i) =>
    h('button', { type: 'button', onclick: () => onChoose(i) }, h('span', { class: 'num' }, String(i + 1)), shortcutView(c)),
  );
  return {
    element: h('div', { class: 'choices' }, ...buttons),
    buttons,
    reveal(chosen, right) {
      buttons.forEach((b, i) => {
        b.disabled = true;
        if (i === right) b.classList.add('right');
        else if (i === chosen) b.classList.add('wrong');
      });
    },
  };
}
