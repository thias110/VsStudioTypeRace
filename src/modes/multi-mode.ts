// Multiplayer page (#/multi): LAN races (or quiz games) against friends. Name, rooms, ready,
// start lights, one lane per player with a car that moves with their progress, live ranking,
// results; a quiz room shows the questions instead (multi-quiz.ts).
// Needs the server of `npm run multi`; the rest of the app stays 100 % local.
import { COMMAND_MODULES, SNIPPET_LANGUAGES } from '../data/schema.ts';
import type { QuizCategory, TypingItem } from '../data/schema.ts';
import { QUIZ_COUNTS, QUIZ_MODE_IDS } from '../engine/quiz.ts';
import { MultiClient, RESUME_SECONDS, defaultSocketUrl } from '../net/client.ts';
import type { ConnectionState } from '../net/client.ts';
import { SampleBuffer, approach, emptyAnnounceState, raceAnnouncements } from '../net/live.ts';
import type { AnnounceState } from '../net/live.ts';
import {
  DEFAULT_QUIZ_CONFIG,
  DEFAULT_RACE_CONFIG,
  FINISH_GRACE_MS,
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
  NAME_MAX_LENGTH,
  ROOM_NAME_MAX_LENGTH,
  STATE_INTERVAL_MS,
  familySources,
  isQuizConfig,
  ordinal,
  sanitizeName,
} from '../net/protocol.ts';
import type { QuizConfig, RaceConfig, RaceResultsPayload, RaceStatePayload, RacerView, RoomConfig, RoomSummary, RoomView, ServerMessage } from '../net/protocol.ts';
import { clockText, configLabel, graceText, phaseLabel, placeLabel, resultVerdict, secondsLeft, startSignal } from '../net/race-view.ts';
import type { TypingSession } from '../engine/typing.ts';
import { repository } from '../storage/repository.ts';
import type { TypingSessionResult, TypingSource } from '../storage/repository.ts';
import { append, clear, formatPercent, formatSeconds, h, tableWrap } from '../ui/dom.ts';
import type { Cleanup } from '../ui/dom.ts';
import { QUIZ_MODE_LABELS, SAVE_FAILED_MESSAGE, sourceLabel } from '../ui/labels.ts';
import { createMultiQuiz } from './multi-quiz.ts';
import { categorySelect, quizChoiceName } from './quiz-mode.ts';
import { createTypingEditor, typingResult } from './typing-editor.ts';

/** Other players are drawn this far in the past, between two server states. */
const RENDER_DELAY_MS = STATE_INTERVAL_MS * 1.5;
const ROOM_LIST_REFRESH_MS = 3000;
/** How long the page waits for the server to confirm the rank before saving without it. */
const RANK_WAIT_MS = 5000;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** The car: a home-made side view (body, cabin window, two wheels), coloured with currentColor. */
function carSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 44 22');
  svg.setAttribute('class', 'car');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const parts: [string, Record<string, string>][] = [
    ['path', { d: 'M2 15.5 Q2 11 7 10 L14 9 L19.5 4.5 Q20.5 3.6 22 3.6 H29 Q32 3.6 34 6.5 L36 9 L40 9.8 Q42.5 10.4 42.5 13.5 V16 H2 Z', fill: 'currentColor' }],
    ['path', { d: 'M21 5.6 H28.6 Q30.6 5.6 32 8.6 H17.6 Z', class: 'car-window' }],
    ['rect', { x: '39.2', y: '11', width: '2.6', height: '1.8', rx: '0.6', class: 'car-light' }],
    ['circle', { cx: '11', cy: '16.5', r: '4', class: 'car-wheel' }],
    ['circle', { cx: '33', cy: '16.5', r: '4', class: 'car-wheel' }],
    ['circle', { cx: '11', cy: '16.5', r: '1.4', class: 'car-hub' }],
    ['circle', { cx: '33', cy: '16.5', r: '1.4', class: 'car-hub' }],
  ];
  for (const [tag, attrs] of parts) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}

interface Lane {
  id: string;
  row: HTMLElement;
  road: HTMLElement;
  wpm: HTMLElement;
  rank: HTMLElement;
  buffer: SampleBuffer;
  shown: number;
  racer: RacerView;
}

interface Race {
  raceId: string;
  itemId: string;
  length: number;
  startAt: number;
  item: TypingItem | null;
  session: TypingSession | null;
  spectator: boolean;
  lanes: Map<string, Lane>;
  state: RaceStatePayload | null;
  results: RaceResultsPayload | null;
  announce: AnnounceState;
  started: boolean;
  lastSecond: number;
  finishedLocally: boolean;
  /** The run, waiting for its rank before being saved. */
  pending: { result: TypingSessionResult; timer: number } | null;
  saved: 'no' | 'ok' | 'failed';
}

async function findItem(config: RaceConfig, itemId: string): Promise<TypingItem | null> {
  // Same catalogue on every PC: look in the family of the room first, then everywhere.
  const first: readonly string[] = config.family === 'code' ? SNIPPET_LANGUAGES : COMMAND_MODULES;
  const rest = [...SNIPPET_LANGUAGES, ...COMMAND_MODULES].filter((s) => !first.includes(s));
  for (const source of [...first, ...rest]) {
    const found = (await repository().listTypingItems(source as TypingSource)).find((i) => i.id === itemId);
    if (found) return found;
  }
  return null;
}

/**
 * Re-renders `container` and puts the focus back on the same control (same label or text):
 * the lists are rebuilt on every server snapshot, the keyboard must not be thrown to the top.
 */
function keepFocus(container: HTMLElement, render: () => void): void {
  const active = document.activeElement as HTMLElement | null;
  const inside = active && container.contains(active);
  const key = inside ? (active.getAttribute('aria-label') ?? active.id ?? '') || active.textContent : null;
  const tag = inside ? active.tagName : '';
  render();
  if (!inside || key === null) return;
  const match = [...container.querySelectorAll<HTMLElement>(tag)].find((el) => ((el.getAttribute('aria-label') ?? el.id ?? '') || el.textContent) === key);
  match?.focus({ preventScroll: true });
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function renderMultiMode(root: HTMLElement): Cleanup {
  const prefs = repository().getPreferences().multi ?? {};
  let name = prefs.name ?? '';
  let draft: RoomConfig = { ...(prefs.config ?? DEFAULT_RACE_CONFIG) };
  let quizCategories: QuizCategory[] = [];
  let client: MultiClient | null = null;
  let room: RoomView | null = null;
  let you = '';
  let rooms: RoomSummary[] = [];
  let race: Race | null = null;
  let frame = 0;
  let lastFrameAt = 0;
  let listTimer: number | undefined;
  /** Runs the start even when the page gets no animation frames (in the background). */
  let startTimer: number | undefined;
  let destroyed = false;

  // ----- layout -----
  const status = h('div', { class: 'multi-status', role: 'status' });
  const errorBox = h('p', { class: 'multi-error', role: 'alert' });
  const identity = h('section', { class: 'multi-identity', 'aria-label': 'Pseudo' });
  const lobbyView = h('section', { class: 'multi-lobby', 'aria-label': 'Salons', hidden: true });
  const roomView = h('section', { class: 'room-panel', hidden: true, 'aria-labelledby': 'room-title' });
  // Race announcements (arrivals, start, end), never the progress of every key.
  const announcer = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const lights = h('div', { class: 'lights', 'aria-hidden': 'true' }, h('span', { class: 'light' }), h('span', { class: 'light' }), h('span', { class: 'light' }));
  const signalText = h('strong', { class: 'signal-text', 'aria-hidden': 'true' }, '');
  const raceNote = h('p', { class: 'race-note' });
  const track = h('div', { class: 'race-track', role: 'img', 'aria-label': 'Piste de course' });
  const ranking = h('ol', { class: 'race-ranking', 'aria-label': 'Classement en direct' });
  const own = {
    wpm: h('strong', {}, '0'),
    accuracy: h('strong', {}, '100 %'),
    time: h('strong', {}, '0.00 s'),
  };
  const ownReadout = h(
    'div',
    { class: 'readout race-readout' },
    h('div', { class: 'figure main' }, own.wpm, h('span', {}, 'mots par minute')),
    h('div', { class: 'figure' }, own.accuracy, h('span', {}, 'précision')),
    h('div', { class: 'figure' }, own.time, h('span', {}, 'temps')),
  );
  const itemTitle = h('div', { class: 'item-title' });
  const editor = createTypingEditor({
    onChange: onTyped,
    onFinish: () => void finishLocally(),
    onEscape: () => {},
    canType: () => race !== null && race.started && !race.spectator,
    onRefused: () => {
      raceNote.textContent = 'Attends le départ : les touches ne comptent qu\'au feu vert.';
    },
  });
  const typing = h('div', { class: 'race-typing' }, ownReadout, itemTitle, editor.element, editor.blockedNote, h('p', { class: 'hint' }, 'Tab insère l\'indentation attendue, Maj+Tab sort de la zone de frappe. Retour arrière corrige.'));
  const spectatorNote = h('p', { class: 'note spectator-note', hidden: true }, 'Tu regardes cette course : tu joueras la suivante.');
  const results = h('section', { class: 'result race-results', hidden: true, 'aria-label': 'Résultats de la course' });
  const raceView = h(
    'section',
    { class: 'race', hidden: true, 'aria-label': 'Course' },
    h('div', { class: 'race-signal' }, lights, signalText, raceNote),
    h('div', { class: 'race-board' }, track, h('aside', { class: 'race-side' }, h('h2', {}, 'Classement'), ranking)),
    spectatorNote,
    typing,
    results,
  );

  const quiz = createMultiQuiz({
    you: () => you,
    send: (type, payload) => void client?.send(type, payload),
    serverNow: () => client?.serverNow() ?? Date.now(),
    categories: () => quizCategories,
    config: () => (room && isQuizConfig(room.config) ? room.config : null),
    isHost: () => room?.hostId === you,
    isSpectator: () => room?.players.find((p) => p.id === you)?.spectator ?? false,
    rematch: () => client?.send('race:rematch', {}),
    leave: () => leaveRoom(),
    say,
  });

  clear(root);
  append(
    root,
    h(
      'header',
      { class: 'mode-header' },
      h('h1', {}, 'Multijoueur'),
      h('p', { class: 'intro' }, 'Course ou quiz en réseau local contre tes amis : même texte (ou mêmes questions), même départ, le meilleur gagne.'),
    ),
    status,
    errorBox,
    identity,
    lobbyView,
    roomView,
    raceView,
    quiz.el,
    announcer,
  );

  /** Name of a quiz category (or mix) for the room labels. */
  function quizName(id: string): string {
    return quizChoiceName(quizCategories, id);
  }

  function say(text: string): void {
    if (!text) return;
    // Same text twice in a row: changed slightly so it is read again.
    announcer.textContent = announcer.textContent === text ? `${text} ` : text;
  }

  function showError(text: string): void {
    errorBox.textContent = text;
  }

  // ----- connection -----
  function renderStatus(state: ConnectionState | 'idle'): void {
    clear(status);
    status.className = `multi-status ${state}`;
    const host = location.host;
    const text: Record<ConnectionState | 'idle', string> = {
      idle: 'Pas encore connecté.',
      connecting: `Connexion au serveur ${host}…`,
      open: `Connecté au serveur ${host}${name ? ` en tant que ${name}` : ''}.`,
      reconnecting: `Connexion perdue, nouvelle tentative… Ta place est gardée ${RESUME_SECONDS} secondes.`,
      closed: `Serveur multijoueur injoignable${client?.closeReason ? ` (${client.closeReason})` : ''}.`,
    };
    append(status, h('span', { class: 'conn-dot', 'aria-hidden': 'true' }), h('p', {}, text[state]));
    if (state === 'closed') {
      append(
        status,
        h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => connect() }, 'Réessayer'),
        h(
          'div',
          { class: 'multi-help' },
          h('p', {}, 'Le mode multijoueur a besoin du petit serveur du projet, lancé sur un des PC :'),
          h('p', {}, h('code', { class: 'sym' }, 'npm run multi')),
          h('p', {}, 'Puis ouvre l\'adresse « Réseau local » qu\'il affiche (par exemple http://192.168.1.20:4173/#/multi) sur chaque PC, dans Chrome ou Edge. Tout le reste de l\'application marche sans serveur.'),
        ),
      );
    }
  }

  function connect(): void {
    client?.close();
    showError('');
    const c = new MultiClient({ url: defaultSocketUrl(location), name });
    client = c;
    renderStatus('connecting');
    c.onState((s) => {
      if (client !== c) return;
      renderStatus(s);
      if (s === 'closed') {
        room = null;
        stopRace();
        renderAll();
      }
    });
    c.onMessage((m) => {
      if (client === c) receive(m);
    });
  }

  // ----- identity -----
  function renderIdentity(): void {
    clear(identity);
    const input = h('input', { type: 'text', class: 'form-control text-input', id: 'multi-name', maxlength: NAME_MAX_LENGTH, value: name, autocomplete: 'nickname', spellcheck: 'false' });
    const submit = (e: Event) => {
      e.preventDefault();
      const clean = sanitizeName(input.value);
      if (!clean) {
        showError('Choisis un pseudo de 1 à 20 caractères.');
        input.focus();
        return;
      }
      showError('');
      name = clean;
      repository().setPreferences({ multi: { name, config: draft } });
      if (client && client.state === 'open') {
        client.rename(name);
        renderStatus('open');
      } else connect();
      renderIdentity();
    };
    const inRoom = room !== null;
    append(
      identity,
      h(
        'form',
        { class: 'toolbar name-form', onsubmit: submit },
        h('label', { for: 'multi-name' }, 'Ton pseudo'),
        input,
        h('button', { type: 'submit', class: client ? 'btn btn-outline-ink' : 'btn btn-ink', disabled: inRoom }, client ? 'Changer de pseudo' : 'Se connecter'),
      ),
      inRoom ? h('p', { class: 'note' }, 'Pour changer de pseudo, quitte d\'abord le salon.') : null,
    );
    input.disabled = inRoom;
  }

  // ----- lobby: the rooms of the server -----
  /** Game of the room (race or quiz), then its settings. */
  function configControls(config: RoomConfig, onChange: (c: RoomConfig) => void, disabled = false): HTMLElement {
    const game = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Jeu', disabled },
      h('option', { value: 'race', selected: !isQuizConfig(config) }, 'Course de frappe'),
      h('option', { value: 'quiz', selected: isQuizConfig(config) }, 'Quiz'),
    );
    game.addEventListener('change', () => onChange(game.value === 'quiz' ? { ...DEFAULT_QUIZ_CONFIG } : { ...DEFAULT_RACE_CONFIG }));
    return h('div', { class: 'toolbar', role: 'group', 'aria-label': 'Jeu du salon' }, game, isQuizConfig(config) ? quizControls(config, onChange, disabled) : raceControls(config, onChange, disabled));
  }

  function quizControls(config: QuizConfig, onChange: (c: QuizConfig) => void, disabled: boolean): HTMLElement {
    const category = categorySelect(quizCategories, config.category, (v) => onChange({ ...config, category: v }), 'multi-quiz-category');
    category.setAttribute('aria-label', 'Catégorie du quiz');
    category.classList.add('w-auto');
    category.disabled = disabled;
    const mode = h('select', { class: 'form-select w-auto', 'aria-label': 'Mode du quiz', disabled }, ...QUIZ_MODE_IDS.map((m) => h('option', { value: m, selected: m === config.mode }, `${QUIZ_MODE_LABELS[m].name} (${QUIZ_MODE_LABELS[m].rule})`)));
    const count = h('select', { class: 'form-select w-auto', 'aria-label': 'Nombre de questions', disabled }, ...QUIZ_COUNTS.map((n) => h('option', { value: String(n), selected: n === config.count }, `${n} questions`)));
    mode.addEventListener('change', () => onChange({ ...config, mode: mode.value as QuizConfig['mode'] }));
    count.addEventListener('change', () => onChange({ ...config, count: Number(count.value) }));
    return h('span', { class: 'toolbar', role: 'group', 'aria-label': 'Questions du quiz' }, category, mode, count);
  }

  function raceControls(config: RaceConfig, onChange: (c: RaceConfig) => void, disabled: boolean): HTMLElement {
    const sources = familySources(config.family);
    const family = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Type de texte', disabled },
      h('option', { value: 'code', selected: config.family === 'code' }, 'Extraits de code'),
      h('option', { value: 'commands', selected: config.family === 'commands' }, 'Commandes'),
    );
    const source = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': config.family === 'code' ? 'Langage' : 'Module', disabled },
      h('option', { value: 'all' }, config.family === 'code' ? 'Tous les langages' : 'Tous les modules'),
      ...sources.map((s) => h('option', { value: s, selected: s === config.source }, sourceLabel(s))),
    );
    const difficulty = h(
      'select',
      { class: 'form-select w-auto', 'aria-label': 'Longueur', disabled },
      h('option', { value: '1', selected: config.difficulty === '1' }, 'Courts'),
      h('option', { value: '2', selected: config.difficulty === '2' }, 'Moyens'),
      h('option', { value: '3', selected: config.difficulty === '3' }, 'Longs'),
      h('option', { value: 'all', selected: config.difficulty === 'all' }, 'Toutes les longueurs'),
    );
    const school = h('input', { type: 'checkbox', checked: config.schoolOnly, disabled });
    family.addEventListener('change', () => onChange({ ...config, family: family.value as RaceConfig['family'], source: 'all' }));
    source.addEventListener('change', () => onChange({ ...config, source: source.value }));
    difficulty.addEventListener('change', () => onChange({ ...config, difficulty: difficulty.value as RaceConfig['difficulty'] }));
    school.addEventListener('change', () => onChange({ ...config, schoolOnly: school.checked }));
    return h(
      'div',
      { class: 'toolbar', role: 'group', 'aria-label': 'Texte de la course' },
      family,
      source,
      difficulty,
      config.family === 'code' ? h('label', { class: 'check' }, school, ' Style école seulement') : null,
    );
  }

  function renderLobby(): void {
    lobbyView.hidden = !(client?.state === 'open' && room === null && name);
    if (lobbyView.hidden) return;
    keepFocus(lobbyView, fillLobby);
  }

  function fillLobby(): void {
    // The room name being typed survives the refresh of the list.
    const typedName = lobbyView.querySelector<HTMLInputElement>('#room-name')?.value;
    clear(lobbyView);
    const roomName = h('input', { type: 'text', class: 'form-control text-input', id: 'room-name', maxlength: ROOM_NAME_MAX_LENGTH, value: typedName ?? `Salon de ${name}` });
    append(
      lobbyView,
      h('h2', {}, 'Salons ouverts'),
      rooms.length
        ? h(
            'ul',
            { class: 'room-cards' },
            ...rooms.map((r) =>
              h(
                'li',
                {},
                h('div', { class: 'room-card-text' },
                  h('strong', {}, r.name),
                  h('span', { class: 'note' }, configLabel(r.config, quizName)),
                  h('span', { class: 'note' }, `${phaseLabel(r.phase, r.config)}${r.phase === 'countdown' || r.phase === 'racing' ? ' (tu entrerais en spectateur)' : ''}, ${r.players} / ${r.maxPlayers} joueurs`),
                ),
                h('button', { class: 'btn btn-outline-ink', type: 'button', disabled: r.players >= r.maxPlayers, onclick: () => client?.send('room:join', { roomId: r.id }), 'aria-label': r.players >= r.maxPlayers ? `${r.name} : salon plein` : `Rejoindre ${r.name}` }, r.players >= r.maxPlayers ? 'Plein' : 'Rejoindre'),
              ),
            ),
          )
        : h('p', { class: 'empty' }, 'Aucun salon pour l\'instant : crée le premier, tes amis le verront ici.'),
      h('h2', { class: 'setup-title' }, 'Créer un salon'),
      h(
        'form',
        {
          class: 'create-room',
          onsubmit: (e: Event) => {
            e.preventDefault();
            const n = sanitizeName(roomName.value, ROOM_NAME_MAX_LENGTH);
            if (!n) {
              showError('Donne un nom au salon (1 à 30 caractères).');
              return;
            }
            showError('');
            repository().setPreferences({ multi: { name, config: draft } });
            client?.send('room:create', { name: n, config: draft });
          },
        },
        h('div', { class: 'toolbar' }, h('label', { for: 'room-name' }, 'Nom du salon'), roomName),
        configControls(draft, (c) => {
          draft = c;
          repository().setPreferences({ multi: { name, config: draft } });
          renderLobby();
        }),
        h('p', { class: 'note' }, `Jusqu'à ${MAX_PLAYERS_PER_ROOM} joueurs par salon. Les raccourcis ne se jouent pas en course. En quiz, le serveur chronomètre les réponses.`),
        h('div', { class: 'toolbar' }, h('button', { type: 'submit', class: 'btn btn-ink' }, 'Créer le salon')),
      ),
    );
  }

  function refreshRooms(): void {
    window.clearInterval(listTimer);
    listTimer = undefined;
    if (client?.state !== 'open' || room !== null) return;
    client.send('room:list', {});
    listTimer = window.setInterval(() => client?.send('room:list', {}), ROOM_LIST_REFRESH_MS);
  }

  // ----- room -----
  /** Open state of the folding parts of the room panel, kept across snapshots. */
  const openDetails = new Set<string>();

  function details(key: string, summary: string, ...content: HTMLElement[]): HTMLElement {
    const d = h('details', { class: key, open: openDetails.has(key) }, h('summary', {}, summary), ...content);
    d.addEventListener('toggle', () => {
      if (d.open) openDetails.add(key);
      else openDetails.delete(key);
    });
    return d;
  }

  function renderRoom(): void {
    roomView.hidden = room === null;
    if (!room) return;
    keepFocus(roomView, fillRoom);
  }

  function fillRoom(): void {
    if (!room) return;
    const r = room;
    const me = r.players.find((p) => p.id === you);
    const host = r.hostId === you;
    const racers = r.players.filter((p) => p.connected && !p.spectator);
    const allReady = racers.length >= MIN_PLAYERS_TO_START && racers.every((p) => p.ready);
    const inLobby = r.phase === 'lobby';
    clear(roomView);
    const startReason = racers.length < MIN_PLAYERS_TO_START ? `Il faut au moins ${MIN_PLAYERS_TO_START} joueurs connectés.` : !allReady ? 'Tous les joueurs doivent être prêts.' : '';
    const others = r.players.filter((p) => p.id !== you && p.connected);
    const giveSelect = h('select', { class: 'form-select w-auto', 'aria-label': 'Joueur qui devient maître du salon' }, ...others.map((p) => h('option', { value: p.id }, p.name)));
    if (!inLobby) {
      // During the race the track and the ranking show the players: the panel shrinks to one line.
      roomView.classList.add('compact');
      append(
        roomView,
        h('div', { class: 'room-head' }, h('h2', { id: 'room-title', tabindex: '-1' }, r.name), h('span', { class: 'badge' }, phaseLabel(r.phase, r.config)), h('span', { class: 'note' }, configLabel(r.config, quizName)), h('button', { type: 'button', class: 'btn btn-outline-ink room-leave', onclick: leaveRoom }, 'Quitter le salon')),
      );
      return;
    }
    roomView.classList.remove('compact');
    append(
      roomView,
      h('div', { class: 'room-head' }, h('h2', { id: 'room-title', tabindex: '-1' }, r.name), h('span', { class: 'badge' }, phaseLabel(r.phase, r.config))),
      h('p', { class: 'note' }, configLabel(r.config, quizName)),
      h(
        'ul',
        { class: 'player-list', 'aria-label': 'Joueurs du salon' },
        ...r.players.map((p) =>
          h(
            'li',
            { 'data-lane': String(p.lane) },
            h('span', { class: 'lane-chip', 'aria-hidden': 'true' }),
            h('strong', {}, p.name),
            p.id === you ? h('span', { class: 'note' }, '(toi)') : null,
            p.id === r.hostId ? h('span', { class: 'badge warn' }, 'maître du salon') : null,
            !p.connected ? h('span', { class: 'badge' }, 'déconnecté') : p.spectator ? h('span', { class: 'badge' }, 'spectateur') : inLobby ? h('span', { class: p.ready ? 'badge ok' : 'badge' }, p.ready ? 'prêt' : 'pas prêt') : null,
          ),
        ),
      ),
      inLobby && host
        ? details('room-config', isQuizConfig(r.config) ? 'Changer le jeu ou les questions' : 'Changer le jeu ou le texte de la course', configControls(r.config, (c) => client?.send('room:config', { config: c })))
        : null,
      inLobby
        ? h(
            'div',
            { class: 'toolbar' },
            me && !me.spectator
              ? h('button', { type: 'button', class: me.ready ? 'btn btn-outline-ink' : 'btn btn-ink', 'aria-pressed': me.ready ? 'true' : 'false', onclick: () => client?.send('player:ready', { ready: !me.ready }) }, me.ready ? 'Prêt (annuler)' : 'Je suis prêt')
              : null,
            host ? h('button', { type: 'button', class: allReady ? 'btn btn-ink' : 'btn btn-outline-ink', disabled: !allReady, onclick: () => client?.send('race:start', {}) }, isQuizConfig(r.config) ? 'Lancer le quiz' : 'Lancer la course') : null,
            h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: leaveRoom }, 'Quitter le salon'),
          )
        : h('div', { class: 'toolbar' }, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: leaveRoom }, 'Quitter le salon')),
      inLobby && host && startReason ? h('p', { class: 'note' }, startReason) : null,
      inLobby && !host ? h('p', { class: 'note' }, `Le maître du salon lance ${isQuizConfig(r.config) ? 'le quiz' : 'la course'} quand tout le monde est prêt.`) : null,
      host && others.length
        ? details('room-host', 'Donner la main à un autre joueur', h('div', { class: 'toolbar' }, giveSelect, h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: () => client?.send('room:host', { playerId: giveSelect.value }) }, 'Le faire maître du salon')))
        : null,
    );
  }

  function leaveRoom(): void {
    client?.send('room:leave', {});
  }

  // ----- race -----
  function buildLanes(state: RaceStatePayload): void {
    if (!race) return;
    clear(track);
    race.lanes.clear();
    for (const r of [...state.racers].sort((a, b) => a.lane - b.lane)) {
      const wpm = h('span', { class: 'lane-wpm' }, '0', h('small', {}, ' mots/min'));
      const rank = h('span', { class: 'lane-rank', hidden: true });
      const road = h('div', { class: 'road' }, h('span', { class: 'trace' }), carSvg(), rank);
      const row = h(
        'div',
        { class: r.id === you ? 'lane you' : 'lane', 'data-lane': String(r.lane) },
        h('span', { class: 'lane-name' }, h('span', { class: 'lane-num', 'aria-hidden': 'true' }, String(r.lane + 1)), r.name, r.id === you ? h('small', {}, ' (toi)') : null),
        road,
        wpm,
      );
      track.appendChild(row);
      race.lanes.set(r.id, { id: r.id, row, road, wpm, rank, buffer: new SampleBuffer(), shown: 0, racer: r });
    }
    track.setAttribute('aria-label', `Piste de course : ${state.racers.length} joueurs. Le classement en direct est à côté.`);
  }

  async function onCountdown(p: { raceId: string; itemId: string; length: number; startAtServerMs: number }): Promise<void> {
    if (race?.raceId === p.raceId) return; // already known (reconnection)
    stopRace();
    const spectator = room?.players.find((x) => x.id === you)?.spectator ?? false;
    race = {
      raceId: p.raceId,
      itemId: p.itemId,
      length: p.length,
      startAt: p.startAtServerMs,
      item: null,
      session: null,
      spectator,
      lanes: new Map(),
      state: null,
      results: null,
      announce: emptyAnnounceState(),
      started: false,
      lastSecond: -1,
      finishedLocally: false,
      pending: null,
      saved: 'no',
    };
    const current = race;
    clear(track);
    clear(ranking);
    results.hidden = true;
    raceNote.textContent = '';
    signalText.textContent = '';
    renderAll();
    if (!spectator) {
      const config = room && !isQuizConfig(room.config) ? room.config : DEFAULT_RACE_CONFIG;
      const item = await findItem(config, p.itemId);
      if (race !== current) return;
      if (!item || item.code.length !== p.length) {
        current.spectator = true;
        showError('Ce texte n\'existe pas sur ce poste (ou il est différent) : mets l\'application à jour pour avoir la même version que le serveur. Tu regardes cette course.');
        renderAll();
      } else {
        current.item = item;
        current.session = editor.load(item);
        clear(itemTitle);
        append(itemTitle, h('h2', {}, item.title), h('p', { class: 'meta' }, h('span', { class: 'badge' }, sourceLabel(item.language)), ...item.tags.map((t) => h('span', { class: t === 'ecole' ? 'tag school' : 'tag' }, t === 'ecole' ? 'style école' : t))));
        editor.render();
      }
    }
    const left = p.startAtServerMs - (client?.serverNow() ?? p.startAtServerMs);
    if (left > 0) say(`Départ dans ${secondsLeft(left)} secondes. ${current.spectator ? '' : 'Prépare-toi à taper.'}`);
    window.clearInterval(startTimer);
    startTimer = window.setInterval(() => {
      if (race !== current || current.started) window.clearInterval(startTimer);
      else checkStart();
    }, 50);
    loop();
  }

  function onState(st: RaceStatePayload): void {
    if (!race || race.raceId !== st.raceId) return;
    const first = race.state === null;
    race.state = st;
    if (first || st.racers.some((r) => !race!.lanes.has(r.id))) buildLanes(st);
    for (const r of st.racers) {
      const lane = race.lanes.get(r.id);
      if (!lane) continue;
      lane.racer = r;
      lane.buffer.push(st.serverNow, r.chars);
    }
    renderRanking(st.racers);
    for (const text of raceAnnouncements(race.announce, st.racers, st.deadlineAt, you, st.serverNow, Math.round(FINISH_GRACE_MS / 1000))) say(text);
    // Our rank confirmed by the server: the run can be saved.
    const mine = st.racers.find((r) => r.id === you);
    if (mine?.status === 'finished' && mine.rank !== null) void saveRun(mine.rank, st.racers.length);
  }

  function renderRanking(racers: readonly RacerView[]): void {
    clear(ranking);
    for (const r of racers) {
      append(
        ranking,
        h(
          'li',
          { class: r.id === you ? 'you' : '', 'data-lane': String(r.lane) },
          h('span', { class: 'rank-pos' }, r.rank !== null ? ordinal(r.rank) : r.status === 'racing' ? '' : '–'),
          h('span', { class: 'lane-chip', 'aria-hidden': 'true' }),
          h('span', { class: 'rank-name' }, r.name, r.id === you ? ' (toi)' : ''),
          h('span', { class: 'rank-detail' }, r.status === 'finished' ? `${Math.round(r.wpm)} mots/min` : r.status === 'left' ? 'parti' : r.status === 'dnf' ? 'non classé' : `${Math.round((r.chars / (race?.length ?? 1)) * 100)} %`),
        ),
      );
    }
  }

  function onTyped(): void {
    if (!race || !race.session || !race.started) return;
    editor.render();
    if (!race.session.finished) client?.progress(race.raceId, race.session.snapshot().correctLength);
    updateOwn();
  }

  function updateOwn(): void {
    const s = race?.session;
    if (!s) return;
    const now = performance.now();
    const started = race!.started;
    own.wpm.textContent = started && (s.finished || s.elapsedMs(now) >= 1000) ? String(Math.round(s.wpm(now))) : '0';
    own.accuracy.textContent = formatPercent(s.accuracy());
    own.time.textContent = formatSeconds(started ? s.elapsedMs(now) : 0);
  }

  async function finishLocally(): Promise<void> {
    const r = race;
    if (!r || !r.session || !r.item || r.finishedLocally) return;
    r.finishedLocally = true;
    const now = performance.now();
    const result = typingResult(r.session, r.item, now, { multi: { raceId: r.raceId, rank: null, players: r.state?.racers.length ?? 1 } });
    client?.send('race:progress', { raceId: r.raceId, chars: r.length });
    client?.send('race:finish', { raceId: r.raceId, durationMs: result.durationMs, wpm: result.wpm, accuracy: result.accuracy });
    raceNote.textContent = 'Arrivé ! En attente du classement…';
    updateOwn();
    r.pending = { result, timer: window.setTimeout(() => void saveRun(null, r.state?.racers.length ?? 1), RANK_WAIT_MS) };
  }

  async function saveRun(rank: number | null, players: number): Promise<void> {
    const r = race;
    if (!r?.pending) return;
    const { result, timer } = r.pending;
    r.pending = null;
    window.clearTimeout(timer);
    const run: TypingSessionResult = { ...result, multi: { raceId: r.raceId, rank, players: Math.max(players, rank ?? 1) } };
    r.saved = (await repository().saveSession(run)) ? 'ok' : 'failed';
    raceNote.textContent = rank !== null ? `Arrivé ${ordinal(rank)} ! ${r.saved === 'ok' ? 'Résultat enregistré.' : SAVE_FAILED_MESSAGE}` : r.saved === 'ok' ? 'Arrivé ! Résultat enregistré sans classement.' : SAVE_FAILED_MESSAGE;
    if (r.results) renderResults(r.results);
  }

  function onResults(res: RaceResultsPayload): void {
    if (!race || race.raceId !== res.raceId) return;
    race.results = res;
    const state: RaceStatePayload = { raceId: res.raceId, serverNow: client?.serverNow() ?? 0, length: res.length, startAt: race.startAt, deadlineAt: null, racers: res.results };
    if (race.lanes.size === 0) buildLanes(state);
    onState(state);
    const mine = res.results.find((r) => r.id === you);
    // The server ended the race before our rank arrived (or we were too late): save without it.
    if (race.pending) void saveRun(mine?.rank ?? null, res.results.length);
    renderResults(res);
    say(`Course terminée. ${resultVerdict(mine?.rank ?? null, res.results.length, mine?.status ?? null)}`);
    renderAll();
  }

  function renderResults(res: RaceResultsPayload): void {
    const mine = res.results.find((r) => r.id === you);
    const host = room?.hostId === you;
    clear(results);
    results.className = `result race-results${mine?.rank === 1 ? ' record' : ''}`;
    results.hidden = false;
    append(
      results,
      h('h2', {}, resultVerdict(mine?.rank ?? null, res.results.length, mine?.status ?? null)),
      tableWrap(
        h(
          'table',
          {},
          h('tr', {}, h('th', {}, 'Place'), h('th', {}, 'Joueur'), h('th', { class: 'num' }, 'Temps'), h('th', { class: 'num' }, 'Vitesse'), h('th', { class: 'num' }, 'Précision')),
          ...res.results.map((r) =>
            h(
              'tr',
              { class: r.id === you ? 'you' : '' },
              h('td', {}, placeLabel(r.rank, r.status)),
              h('td', {}, r.name, r.id === you ? ' (toi)' : ''),
              h('td', { class: 'num time' }, r.durationMs !== null ? formatSeconds(r.durationMs) : '–'),
              h('td', { class: 'num' }, r.status === 'finished' ? `${Math.round(r.wpm)} mots/min` : `${Math.round((r.chars / res.length) * 100)} % du texte`),
              h('td', { class: 'num' }, r.accuracy !== null ? formatPercent(r.accuracy) : '–'),
            ),
          ),
        ),
      ),
      race?.saved === 'ok' ? h('p', { class: 'note' }, 'Ta course est dans l\'historique (Statistiques, case « Inclure les courses multijoueur »).') : race?.saved === 'failed' ? h('p', { class: 'save-error' }, SAVE_FAILED_MESSAGE) : null,
      h(
        'div',
        { class: 'toolbar' },
        host ? h('button', { type: 'button', class: 'btn btn-ink', onclick: () => client?.send('race:rematch', {}) }, 'Revanche (retour au salon)') : h('p', { class: 'note' }, 'Le maître du salon peut proposer une revanche.'),
        h('button', { class: 'btn btn-outline-ink', type: 'button', onclick: leaveRoom }, 'Quitter le salon'),
      ),
    );
  }

  /** One frame: lights, then every car towards its position (interpolated, eased). */
  function draw(t: number): void {
    frame = 0;
    const r = race;
    if (!r || destroyed) return;
    const dt = lastFrameAt ? Math.min(100, t - lastFrameAt) : 16;
    lastFrameAt = t;
    const serverNow = client?.serverNow() ?? 0;
    const left = r.startAt - serverNow;
    const reduce = reducedMotion();
    const sig = checkStart();
    const phase = r.results ? 'results' : r.started ? 'racing' : 'countdown';
    const grace = r.state && !r.results ? graceText(r.state.deadlineAt, serverNow) : '';
    signalText.textContent = r.results ? 'Arrivée' : !r.started || -left < 1500 ? sig.text : grace || clockText(-left);
    track.classList.toggle('racing', phase === 'racing');

    for (const lane of r.lanes.values()) {
      const mine = lane.id === you && r.session && !r.spectator;
      let target: number;
      if (mine) target = r.session!.snapshot().correctLength / r.length;
      else {
        const v = reduce ? lane.buffer.latest : lane.buffer.valueAt(serverNow - RENDER_DELAY_MS);
        target = (v ?? 0) / r.length;
      }
      if (lane.racer.status === 'finished') target = 1;
      lane.shown = reduce ? target : approach(lane.shown, Math.max(0, Math.min(1, target)), dt, mine ? 60 : 90);
      lane.road.style.setProperty('--p', lane.shown.toFixed(4));
      const wpm = mine && r.started && !r.session!.finished ? (r.session!.elapsedMs(performance.now()) >= 1000 ? r.session!.wpm(performance.now()) : 0) : lane.racer.wpm;
      const text = String(Math.round(wpm));
      if (lane.wpm.firstChild?.textContent !== text) lane.wpm.firstChild!.textContent = text;
      const done = lane.racer.status !== 'racing';
      lane.row.classList.toggle('finished', lane.racer.status === 'finished');
      lane.row.classList.toggle('out', lane.racer.status === 'left' || lane.racer.status === 'dnf');
      lane.row.classList.toggle('moving', !done && phase === 'racing' && Math.abs(target - lane.shown) > 0.002);
      const rankText = lane.racer.rank !== null ? ordinal(lane.racer.rank) : lane.racer.status === 'dnf' ? 'NC' : lane.racer.status === 'left' ? 'parti' : '';
      if (lane.rank.textContent !== rankText) {
        lane.rank.textContent = rankText;
        lane.rank.hidden = rankText === '';
        lane.rank.classList.toggle('first', lane.racer.rank === 1);
      }
    }
    if (r.session && !r.spectator) updateOwn();
    // Keep animating until the results have settled.
    const settling = [...r.lanes.values()].some((l) => Math.abs(l.shown - (l.racer.status === 'finished' ? 1 : l.shown)) > 0.001);
    if (!r.results || settling) loop();
  }

  /**
   * Start lights and GO. Also run by a timer: a page in the background gets no animation
   * frames, but the race must start on time anyway.
   */
  function checkStart(): ReturnType<typeof startSignal> {
    const r = race!;
    const left = r.startAt - (client?.serverNow() ?? 0);
    const sig = startSignal(left);
    lights.classList.toggle('go', sig.go);
    lights.querySelectorAll('.light').forEach((l, i) => l.classList.toggle('on', i < sig.lights));
    if (!r.started && left <= 0) {
      r.started = true;
      // The clock of the run starts at GO for everyone (local time of the server's GO).
      const goLocal = (client?.clock.toLocal(r.startAt) ?? 0) - performance.timeOrigin;
      r.session?.startClock(Math.min(performance.now(), goLocal));
      raceNote.textContent = r.spectator ? '' : 'Tape le texte !';
      if (!r.spectator) editor.focus();
      say('Partez !');
    } else if (!r.started) {
      const s = secondsLeft(left);
      if (s !== r.lastSecond) {
        r.lastSecond = s;
        signalText.textContent = sig.text;
        signalText.classList.remove('tick');
        void signalText.offsetWidth; // restart the CSS animation
        signalText.classList.add('tick');
      }
    }
    return sig;
  }

  function loop(): void {
    if (!frame && !destroyed) frame = requestAnimationFrame(draw);
  }

  function stopRace(): void {
    window.clearInterval(startTimer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastFrameAt = 0;
    if (race?.pending) {
      window.clearTimeout(race.pending.timer);
      // Leaving before the rank arrived: the run is kept anyway.
      void repository().saveSession(race.pending.result);
      race.pending = null;
    }
    race = null;
    editor.load(null);
    clear(itemTitle);
  }

  // ----- messages -----
  function receive(m: ServerMessage): void {
    switch (m.type) {
      case 'welcome':
        you = m.payload.playerId;
        renderStatus('open');
        return;
      case 'room:snapshot': {
        const before = room;
        room = m.payload.room;
        you = m.payload.you;
        if (!room) stopRace();
        else if (room.phase === 'lobby' && race) stopRace();
        if (!room || room.phase === 'lobby' || (quiz.gameId !== null && room.raceId !== quiz.gameId)) quiz.reset();
        if (before?.id !== room?.id) showError('');
        renderAll();
        if (!before && room) roomView.querySelector<HTMLElement>('#room-title')?.focus();
        return;
      }
      case 'room:list_result':
        rooms = m.payload.rooms;
        renderLobby();
        return;
      case 'race:countdown':
        void onCountdown(m.payload);
        return;
      case 'race:state':
        onState(m.payload);
        return;
      case 'race:results':
        onResults(m.payload);
        return;
      case 'quiz:start':
        stopRace();
        quiz.start(m.payload);
        renderAll();
        return;
      case 'quiz:question':
        quiz.question(m.payload);
        renderAll();
        return;
      case 'quiz:answered':
        quiz.answered(m.payload);
        return;
      case 'quiz:joker_result':
        quiz.joker(m.payload);
        return;
      case 'quiz:reveal':
        quiz.reveal(m.payload);
        return;
      case 'quiz:end':
        quiz.end(m.payload);
        renderAll();
        return;
      case 'error':
        showError(m.payload.message);
        if (m.payload.code === 'implausible' && race?.pending) void saveRun(null, race.state?.racers.length ?? 1);
        return;
      case 'time:pong':
        return;
    }
  }

  function renderAll(): void {
    renderIdentity();
    renderLobby();
    renderRoom();
    refreshRooms();
    const inRace = room !== null && race !== null;
    raceView.hidden = !inRace;
    const spectator = race?.spectator ?? false;
    spectatorNote.hidden = !spectator;
    typing.hidden = spectator || race?.results !== null;
    identity.hidden = room !== null;
  }

  void repository()
    .listQuizCategories()
    .then((list) => {
      if (destroyed) return;
      quizCategories = list;
      renderLobby();
      renderRoom();
    });

  renderStatus('idle');
  renderIdentity();
  if (name) connect();
  else identity.querySelector<HTMLInputElement>('input')?.focus();

  return () => {
    destroyed = true;
    window.clearInterval(listTimer);
    if (room) client?.send('room:leave', {});
    stopRace();
    quiz.destroy();
    client?.close();
    editor.destroy();
  };
}
