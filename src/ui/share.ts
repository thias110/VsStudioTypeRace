// "Copier le résultat" and "Enregistrer en image" on the result screens. Everything stays
// local: the clipboard API, or a selectable text when the browser refuses it, and a PNG drawn
// on a canvas (no network call).
import { shareCard, shareText } from '../engine/share.ts';
import type { ShareCard, ShareInput } from '../engine/share.ts';
import { append, h } from './dom.ts';

/** The two buttons, their status line and the fallback text area (hidden until needed). */
export function shareActions(input: ShareInput): HTMLElement {
  const text = shareText(input);
  const status = h('p', { class: 'note share-status', role: 'status', 'aria-live': 'polite' });
  const fallback = h('textarea', { class: 'share-fallback', readonly: true, rows: text.split('\n').length, 'aria-label': 'Résultat à copier' }, text);
  fallback.hidden = true;

  async function copy(): Promise<void> {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = 'Résultat copié dans le presse-papiers.';
    } catch {
      // Refused (permissions, page not focused, http…): the text stays available by hand.
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      status.textContent = 'Le navigateur refuse la copie automatique : le texte est sélectionné ci-dessous, copie-le avec Ctrl+C.';
    }
  }

  async function saveImage(): Promise<void> {
    try {
      const blob = await renderCard(shareCard(input));
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: `vstr-resultat-${input.day}.png` });
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Image enregistrée (dossier des téléchargements).';
    } catch {
      status.textContent = 'Image impossible à créer dans ce navigateur.';
    }
  }

  const wrap = h(
    'div',
    { class: 'share' },
    h(
      'div',
      { class: 'toolbar' },
      h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => void copy() }, 'Copier le résultat'),
      h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => void saveImage() }, 'Enregistrer en image'),
    ),
    status,
  );
  append(wrap, fallback);
  return wrap;
}

// ----- the PNG: the "chronométrage" look, fixed light colours whatever the theme -----

const W = 1200;
const H = 630;
const C = { paper: '#e8ebee', surface: '#f7f8f9', ink: '#000000', graphite: '#4d545c', rule: '#c9ced4', red: '#d0001e', green: '#0a7a4b' };
const FONT = "'Archivo Variable', 'Segoe UI', system-ui, sans-serif";

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

async function renderCard(card: ShareCard): Promise<Blob> {
  // The app font is bundled; wait for it so the canvas does not fall back to a system font.
  await Promise.all([document.fonts?.load(`800 100px ${FONT}`), document.fonts?.load(`500 24px ${FONT}`)].map((p) => p?.catch(() => undefined)));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.surface;
  ctx.fillRect(40, 40, W - 80, H - 80);
  ctx.fillStyle = C.ink;
  ctx.fillRect(40, 40, W - 80, 10);

  // Brand: a stopwatch face with its red second hand.
  ctx.lineWidth = 4;
  ctx.strokeStyle = C.ink;
  ctx.beginPath();
  ctx.arc(100, 110, 20, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = C.red;
  ctx.beginPath();
  ctx.moveTo(100, 110);
  ctx.lineTo(110, 96);
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = `800 30px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('VsStudioTypeRace', 136, 112);
  ctx.fillStyle = C.graphite;
  ctx.font = `500 24px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(card.date, W - 80, 112);
  ctx.textAlign = 'left';

  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(fitText(ctx, card.heading, W - 160), 80, 180);
  ctx.fillStyle = C.ink;
  ctx.font = `750 36px ${FONT}`;
  ctx.fillText(fitText(ctx, card.title, W - 160), 80, 226);

  // The big figure, then the small ones on the same baseline.
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 170px ${FONT}`;
  ctx.fillText(card.main.value, 74, 430);
  const mainWidth = ctx.measureText(card.main.value).width;
  ctx.fillStyle = C.graphite;
  ctx.font = `500 24px ${FONT}`;
  ctx.fillText(card.main.unit, 80, 470);
  let x = Math.max(80 + mainWidth + 70, 520);
  for (const f of card.figures) {
    ctx.fillStyle = C.ink;
    ctx.font = `700 64px ${FONT}`;
    ctx.fillText(f.value, x, 430);
    const w = ctx.measureText(f.value).width;
    ctx.fillStyle = C.graphite;
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText(f.label, x, 470);
    x += Math.max(w, 160) + 60;
  }

  // Timing track with the red needle at the end.
  ctx.fillStyle = C.ink;
  ctx.fillRect(80, 510, W - 160, 3);
  ctx.fillStyle = C.rule;
  for (let i = 0; i <= 10; i++) ctx.fillRect(80 + ((W - 160) * i) / 10, 503, 2, 17);
  ctx.fillStyle = C.red;
  ctx.fillRect(W - 84, 494, 6, 34);
  if (card.verdict) {
    ctx.fillStyle = card.good ? C.green : C.ink;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(fitText(ctx, card.verdict, W - 160), 80, 564);
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}
