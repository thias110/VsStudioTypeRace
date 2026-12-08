// Integration: several real `ws` clients against the real server on an ephemeral port.
// The server clock is shifted (`skew`) to jump over the countdown and the time limits.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { lanAddresses, isPrivateIPv4 } from '../server/addresses.ts';
import { loadQuizCategories, loadRaceItems } from '../server/catalog.ts';
import { originAllowed, startMultiServer } from '../server/multi-server.ts';
import type { MultiServer } from '../server/multi-server.ts';
import { COUNTDOWN_MS, DEFAULT_QUIZ_CONFIG, DEFAULT_RACE_CONFIG, FINISH_GRACE_MS, MAX_PLAYERS_PER_ROOM, RESUME_WINDOW_MS, encode, parseServerMessage } from '../src/net/protocol.ts';
import type { ClientPayloads, ClientType, ServerMessage, ServerPayloads, ServerType } from '../src/net/protocol.ts';
import type { RaceItem } from '../src/net/race-items.ts';
import type { QuizBank } from '../src/net/room.ts';
import { QUIZ_MODES } from '../src/engine/quiz.ts';

const LENGTH = 20;
const items: RaceItem[] = [
  { id: 'php-a', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: LENGTH },
  { id: 'php-b', family: 'code', source: 'php', tags: ['ecole'], difficulty: 1, length: LENGTH },
];
const quiz: QuizBank[] = [{ id: 'git', group: 'langage', questions: [1, 2, 3, 4, 5].map((n) => ({ id: `quiz-git-00${n}`, question: `Question ${n} ?`, answers: ['bonne', 'fausse A', 'fausse B', 'fausse C'] })) }];

let skew = 0;
let server: MultiServer;
let dist: string;
const open: TestClient[] = [];

class TestClient {
  socket: WebSocket;
  messages: ServerMessage[] = [];
  closed: Promise<{ code: number }>;
  private waiters: (() => void)[] = [];

  constructor(headers: Record<string, string> = {}) {
    this.socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers });
    this.socket.on('message', (data) => {
      const p = parseServerMessage(data.toString());
      if (p.ok) this.messages.push(p.message);
      for (const w of this.waiters.splice(0)) w();
    });
    this.closed = new Promise((resolve) => this.socket.on('close', (code) => resolve({ code })));
    this.socket.on('error', () => {});
    open.push(this);
  }

  opened(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.socket.readyState === WebSocket.OPEN) return resolve();
      this.socket.once('open', () => resolve());
      this.socket.once('error', reject);
    });
  }

  send<K extends ClientType>(type: K, payload: ClientPayloads[K]): void {
    this.socket.send(encode(type, payload));
  }

  /** First unread message of this type matching `ok` (it is then consumed), within 2 s. */
  async next<K extends ServerType>(type: K, ok: (p: ServerPayloads[K]) => boolean = () => true): Promise<ServerPayloads[K]> {
    const deadline = Date.now() + 2000;
    for (;;) {
      const index = this.messages.findIndex((m) => m.type === type && ok(m.payload as ServerPayloads[K]));
      if (index !== -1) return this.messages.splice(index, 1)[0].payload as ServerPayloads[K];
      if (Date.now() > deadline) throw new Error(`Pas de ${type} (reçus : ${this.messages.map((m) => m.type).join(', ')})`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 50);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  close(): void {
    this.socket.close();
  }
}

async function player(name: string): Promise<{ c: TestClient; id: string; token: string }> {
  const c = new TestClient();
  await c.opened();
  c.send('hello', { name });
  const w = await c.next('welcome');
  return { c, id: w.playerId, token: w.token };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'vstr-dist-'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>VsStudioTypeRace</title>');
  server = await startMultiServer({ port: 0, host: '127.0.0.1', distDir: dist, items, quiz, now: () => Date.now() + skew, maxConnections: 20, maxConnectionsPerIp: 20 });
});

afterAll(async () => {
  for (const c of open) c.socket.terminate();
  await server.close();
  rmSync(dist, { recursive: true, force: true });
});

describe('serveur multijoueur', () => {
  it('accueille un joueur, liste les salons, répond au ping', async () => {
    const { c, id } = await player('  Alice  ');
    expect(id).toMatch(/^p-/);
    expect(await c.next('room:snapshot')).toEqual({ room: null, you: id });
    c.send('room:list', {});
    expect((await c.next('room:list_result')).rooms).toEqual([]);
    c.send('time:ping', { clientSentAt: 123 });
    const pong = await c.next('time:pong');
    expect(pong.clientSentAt).toBe(123);
    expect(Math.abs(pong.serverNow - (Date.now() + skew))).toBeLessThan(1000);
    c.close();
  });

  it('joue une course complète : salon, prêt, compte à rebours, course, arrivée, classement, déconnexion', async () => {
    const a = await player('Alice');
    const b = await player('Bob');
    const d = await player('Dora');
    a.c.send('room:create', { name: 'Salle 1', config: DEFAULT_RACE_CONFIG });
    const created = await a.c.next('room:snapshot', (p) => p.room !== null);
    const roomId = created.room!.id;
    expect(created.room).toMatchObject({ name: 'Salle 1', hostId: a.id, phase: 'lobby' });
    b.c.send('room:join', { roomId });
    d.c.send('room:join', { roomId });
    await a.c.next('room:snapshot', (p) => p.room?.players.length === 3);

    // Not everyone ready / not the host.
    a.c.send('race:start', {});
    expect((await a.c.next('error')).code).toBe('not_ready');
    for (const p of [a, b, d]) p.c.send('player:ready', { ready: true });
    await a.c.next('room:snapshot', (p) => p.room?.players.every((x) => x.ready) === true);
    b.c.send('race:start', {});
    expect((await b.c.next('error')).code).toBe('not_host');

    a.c.send('race:start', {});
    const cd = await b.c.next('race:countdown');
    expect(cd).toMatchObject({ itemId: expect.stringMatching(/^php-/), length: LENGTH });
    expect(cd.startAtServerMs - (Date.now() + skew)).toBeGreaterThan(COUNTDOWN_MS - 500);
    await d.c.next('race:countdown');

    // No progress before GO.
    b.c.send('race:progress', { raceId: cd.raceId, chars: 1 });
    expect((await b.c.next('error')).code).toBe('too_early');

    // Jump to GO.
    skew += COUNTDOWN_MS;
    await a.c.next('room:snapshot', (p) => p.room?.phase === 'racing');
    skew += 2000; // two seconds into the race
    b.c.send('race:progress', { raceId: cd.raceId, chars: 10 });
    await a.c.next('race:state', (s) => s.racers.some((r) => r.id === b.id && r.chars === 10));

    // Dora drops: the race does not wait for her.
    d.c.close();
    await a.c.next('room:snapshot', (p) => p.room?.players.find((x) => x.id === d.id)?.connected === false);

    // Bob arrives first, then Alice.
    skew += 2000;
    b.c.send('race:finish', { raceId: cd.raceId, durationMs: 4000, wpm: 60, accuracy: 0.95 });
    const st = await a.c.next('race:state', (s) => s.racers.some((r) => r.rank === 1));
    expect(st.racers[0]).toMatchObject({ id: b.id, rank: 1, status: 'finished' });
    expect(st.deadlineAt).not.toBeNull();
    skew += 1000;
    a.c.send('race:finish', { raceId: cd.raceId, durationMs: 5000, wpm: 48, accuracy: 1 });
    const res = await a.c.next('race:results');
    expect(res.results.map((r) => [r.id, r.rank, r.status])).toEqual([[b.id, 1, 'finished'], [a.id, 2, 'finished'], [d.id, null, 'dnf']]);
    expect(res.results[0]).toMatchObject({ durationMs: 4000, wpm: 60, accuracy: 0.95 });
    await b.c.next('race:results');

    // Rematch: back to the lobby.
    a.c.send('race:rematch', {});
    await b.c.next('room:snapshot', (p) => p.room?.phase === 'lobby');
    a.c.close();
    b.c.close();
  });

  it('refuse un résultat invraisemblable et met fin à la course après le délai de 45 s', async () => {
    const a = await player('Alice');
    const b = await player('Bob');
    a.c.send('room:create', { name: 'Salle 2', config: DEFAULT_RACE_CONFIG });
    const roomId = (await a.c.next('room:snapshot', (p) => p.room !== null)).room!.id;
    b.c.send('room:join', { roomId });
    await a.c.next('room:snapshot', (p) => p.room?.players.length === 2);
    a.c.send('player:ready', { ready: true });
    b.c.send('player:ready', { ready: true });
    await a.c.next('room:snapshot', (p) => p.room?.players.every((x) => x.ready) === true);
    a.c.send('race:start', {});
    const cd = await a.c.next('race:countdown');
    skew += COUNTDOWN_MS;
    await a.c.next('room:snapshot', (p) => p.room?.phase === 'racing');
    // 20 characters in 0.1 s: refused.
    a.c.send('race:finish', { raceId: cd.raceId, durationMs: 100, wpm: 2400, accuracy: 1 });
    expect((await a.c.next('error')).code).toBe('implausible');
    skew += 3000;
    a.c.send('race:finish', { raceId: cd.raceId, durationMs: 3000, wpm: 80, accuracy: 1 });
    await b.c.next('race:state', (s) => s.deadlineAt !== null);
    skew += FINISH_GRACE_MS;
    const res = await b.c.next('race:results');
    expect(res.results.map((r) => r.status)).toEqual(['finished', 'dnf']);
    a.c.close();
    b.c.close();
  });

  it('joue un quiz : questions sans la réponse, jokers, chrono du serveur, révélation, classement', async () => {
    const a = await player('Alice');
    const b = await player('Bob');
    a.c.send('room:create', { name: 'Quiz', config: { ...DEFAULT_QUIZ_CONFIG, category: 'git', count: 5 } });
    const roomId = (await a.c.next('room:snapshot', (p) => p.room !== null)).room!.id;
    b.c.send('room:join', { roomId });
    await a.c.next('room:snapshot', (p) => p.room?.players.length === 2);
    a.c.send('player:ready', { ready: true });
    b.c.send('player:ready', { ready: true });
    await a.c.next('room:snapshot', (p) => p.room?.players.every((x) => x.ready) === true);
    a.c.send('race:start', {});
    const start = await b.c.next('quiz:start');
    expect(start.total).toBe(5);
    a.c.send('quiz:answer', { gameId: start.gameId, index: 0, choice: 0 });
    expect((await a.c.next('error')).code).toBe('too_early');

    skew += COUNTDOWN_MS;
    for (let i = 0; i < 5; i++) {
      const q = await a.c.next('quiz:question', (x) => x.index === i);
      await b.c.next('quiz:question', (x) => x.index === i);
      expect(q.options).toHaveLength(4);
      expect(Object.keys(q)).not.toContain('correct');
      if (i === 0) {
        b.c.send('quiz:joker', { gameId: start.gameId, index: 0, joker: 'fifty' });
        const j = await b.c.next('quiz:joker_result');
        expect(j.removed).toHaveLength(2);
        expect(a.c.messages.some((m) => m.type === 'quiz:joker_result')).toBe(false);
      }
      const right = q.options.indexOf('bonne');
      a.c.send('quiz:answer', { gameId: start.gameId, index: i, choice: right });
      await b.c.next('quiz:answered', (x) => x.answered.includes(a.id));
      b.c.send('quiz:answer', { gameId: start.gameId, index: i, choice: (right + 1) % 4 });
      const rev = await a.c.next('quiz:reveal', (x) => x.index === i);
      expect(rev.correctIndex).toBe(right);
      expect(rev.turns.find((t) => t.id === a.id)).toMatchObject({ correct: true });
      expect(rev.turns.find((t) => t.id === b.id)).toMatchObject({ correct: false, points: 0 });
      skew += QUIZ_MODES.classic.revealMs;
    }
    const end = await b.c.next('quiz:end');
    expect(end.asked).toBe(5);
    expect(end.standings.map((s) => [s.id, s.rank, s.correct])).toEqual([[a.id, 1, 5], [b.id, 2, 0]]);
    expect(end.standings[1].jokers).toEqual(['hint', 'x2', 'freeze']);
    await a.c.next('room:snapshot', (p) => p.room?.phase === 'results');

    // A player arriving after the end sees the standing.
    const late = await player('Léo');
    late.c.send('room:join', { roomId });
    expect((await late.c.next('quiz:end')).gameId).toBe(start.gameId);
    for (const c of [a.c, b.c, late.c]) c.close();
  });

  it('met un arrivant tardif en spectateur et laisse revenir un joueur avec son jeton', async () => {
    const a = await player('Alice');
    const b = await player('Bob');
    a.c.send('room:create', { name: 'Salle 3', config: DEFAULT_RACE_CONFIG });
    const roomId = (await a.c.next('room:snapshot', (p) => p.room !== null)).room!.id;
    b.c.send('room:join', { roomId });
    await a.c.next('room:snapshot', (p) => p.room?.players.length === 2);
    a.c.send('player:ready', { ready: true });
    b.c.send('player:ready', { ready: true });
    await a.c.next('room:snapshot', (p) => p.room?.players.every((x) => x.ready) === true);
    a.c.send('race:start', {});
    const cd = await a.c.next('race:countdown');

    const late = await player('Léa');
    late.c.send('room:join', { roomId });
    expect((await late.c.next('race:countdown')).raceId).toBe(cd.raceId);
    const snap = await late.c.next('room:snapshot', (p) => p.room !== null);
    expect(snap.room!.players.find((p) => p.id === late.id)?.spectator).toBe(true);

    // Bob's connection drops, he comes back with his token: same player, same room.
    b.c.socket.terminate();
    await a.c.next('room:snapshot', (p) => p.room?.players.find((x) => x.id === b.id)?.connected === false);
    const again = new TestClient();
    await again.opened();
    again.send('hello', { name: 'Bob', token: b.token });
    expect(await again.next('welcome')).toMatchObject({ playerId: b.id, resumed: true });
    expect((await again.next('room:snapshot', (p) => p.room !== null)).room!.id).toBe(roomId);
    await again.next('race:countdown');

    // Late's connection drops for good: removed after the resume window.
    late.c.socket.terminate();
    await a.c.next('room:snapshot', (p) => p.room?.players.find((x) => x.id === late.id)?.connected === false);
    skew += RESUME_WINDOW_MS;
    await a.c.next('room:snapshot', (p) => p.room?.players.every((x) => x.id !== late.id) === true);
    for (const c of [a.c, again]) c.close();
  });

  it('refuse un septième joueur et un cinquième salon', async () => {
    // The players of the earlier tests are gone for good (resume window over): their rooms close.
    await wait(200); // their sockets finish closing
    skew += RESUME_WINDOW_MS;
    await wait(300);
    const host = await player('Hôte');
    host.c.send('room:create', { name: 'Pleine', config: DEFAULT_RACE_CONFIG });
    const roomId = (await host.c.next('room:snapshot', (p) => p.room !== null)).room!.id;
    const others = [];
    for (let i = 2; i <= MAX_PLAYERS_PER_ROOM; i++) {
      const p = await player(`J${i}`);
      p.c.send('room:join', { roomId });
      await p.c.next('room:snapshot', (s) => s.room !== null);
      others.push(p);
    }
    const seventh = await player('Septième');
    seventh.c.send('room:join', { roomId });
    expect((await seventh.c.next('error')).code).toBe('room_full');

    const hosts = [];
    for (let i = 2; i <= 4; i++) {
      const p = await player(`Hôte ${i}`);
      p.c.send('room:create', { name: `Salle ${i}`, config: DEFAULT_RACE_CONFIG });
      await p.c.next('room:snapshot', (s) => s.room !== null);
      hosts.push(p);
    }
    seventh.c.send('room:create', { name: 'Une de trop', config: DEFAULT_RACE_CONFIG });
    expect((await seventh.c.next('error')).code).toBe('too_many_rooms');
    seventh.c.send('room:list', {});
    expect((await seventh.c.next('room:list_result')).rooms).toHaveLength(4);
    for (const p of [host, ...others, seventh, ...hosts]) p.c.close();
    await wait(200);
  });

  it('rejette les messages invalides, puis ferme un socket qui envoie trop gros', async () => {
    const c = new TestClient();
    await c.opened();
    c.socket.send('pas du json');
    expect((await c.next('error')).code).toBe('bad_message');
    c.send('room:list', {});
    expect((await c.next('error', (e) => e.code === 'not_welcome')).code).toBe('not_welcome');
    c.socket.send(JSON.stringify({ v: 1, type: 'hello', payload: { name: 'x'.repeat(5000) } }));
    expect((await c.closed).code).toBe(1009);
  });

  it('limite le débit de messages par socket', async () => {
    const c = new TestClient();
    await c.opened();
    for (let i = 0; i < 30; i++) c.send('time:ping', { clientSentAt: i });
    expect((await c.next('error')).code).toBe('rate_limited');
    c.close();
  });

  it('refuse une page d\'un autre site (Origin) et sert l\'application construite', async () => {
    const evil = new TestClient({ Origin: 'http://evil.example' });
    await expect(evil.opened()).rejects.toThrow();
    const same = new TestClient({ Origin: `http://127.0.0.1:5173` });
    await same.opened();
    same.close();
    const page = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('VsStudioTypeRace');
    expect((await fetch(`http://127.0.0.1:${server.port}/%2e%2e/%2e%2e/etc/passwd`)).status).toBeGreaterThanOrEqual(403);
    expect((await fetch(`http://127.0.0.1:${server.port}/ws`)).status).toBe(426);
    expect((await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST' })).status).toBe(405);
  });
});

describe('serveur plein', () => {
  it('ferme les connexions au-delà de la limite', async () => {
    const small = await startMultiServer({ port: 0, host: '127.0.0.1', distDir: null, items, maxConnections: 1 });
    try {
      const first = new WebSocket(`ws://127.0.0.1:${small.port}/ws`);
      await new Promise((r) => first.once('open', r));
      const second = new WebSocket(`ws://127.0.0.1:${small.port}/ws`);
      const msg = await new Promise<string>((r) => second.once('message', (d) => r(d.toString())));
      expect(msg).toContain('server_full');
      const code = await new Promise<number>((r) => second.once('close', (c) => r(c)));
      expect(code).toBe(1013);
      first.terminate();
    } finally {
      await small.close();
    }
  });
});

describe('outils du serveur', () => {
  it('reconnaît les adresses IPv4 privées', () => {
    expect(['10.0.0.5', '172.16.0.1', '172.31.255.1', '192.168.1.20'].every(isPrivateIPv4)).toBe(true);
    expect(['8.8.8.8', '172.32.0.1', '127.0.0.1', '169.254.1.1', 'fe80::1'].some(isPrivateIPv4)).toBe(false);
    const ifaces = {
      'Wi-Fi': [{ address: '192.168.1.20', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      Ethernet: [{ address: '10.0.0.7', family: 'IPv4', internal: false }],
    } as unknown as Parameters<typeof lanAddresses>[0];
    expect(lanAddresses(ifaces)).toEqual([{ name: 'Wi-Fi', address: '192.168.1.20' }, { name: 'Ethernet', address: '10.0.0.7' }]);
  });

  it('vérifie l\'origine des pages', () => {
    expect(originAllowed(undefined, 'x')).toBe(true);
    expect(originAllowed('http://192.168.1.20:4173', '192.168.1.20:4173')).toBe(true);
    expect(originAllowed('http://localhost:5173', 'localhost:4173')).toBe(true);
    expect(originAllowed('http://evil.example', '192.168.1.20:4173')).toBe(false);
    expect(originAllowed('null', '192.168.1.20:4173')).toBe(false);
  });

  it('charge les extraits et les commandes du dépôt (sans les raccourcis)', () => {
    const all = loadRaceItems(join(import.meta.dirname, '..', 'data'));
    expect(all.some((i) => i.family === 'code' && i.source === 'php')).toBe(true);
    expect(all.some((i) => i.family === 'commands' && i.source === 'git')).toBe(true);
    expect(all.every((i) => i.length > 0)).toBe(true);
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
  });

  it('charge les questions du quiz du dépôt', () => {
    const banks = loadQuizCategories(join(import.meta.dirname, '..', 'data'));
    expect(banks.length).toBeGreaterThanOrEqual(29);
    expect(banks.find((b) => b.id === 'php')?.group).toBe('langage');
    expect(banks.every((b) => b.questions.length >= 10 && b.questions.every((q) => (q.answers?.length ?? 0) >= 2 || (q.typed?.length ?? 0) >= 1))).toBe(true);
  });
});
