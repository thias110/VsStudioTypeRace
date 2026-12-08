// LAN multiplayer server: serves the built app (dist/) and the WebSocket /ws on the same port.
// The game rules live in src/net/ (pure, unit-tested); this file is the transport: sockets,
// limits (payload, connections, rate), tokens to come back after a drop, timers.
import { randomBytes } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';
import { RateLimiter } from '../src/net/live.ts';
import {
  ERROR_MESSAGES,
  MAX_PAYLOAD_BYTES,
  RATE_LIMIT_PER_SECOND,
  RESUME_WINDOW_MS,
  ROOM_NAME_MAX_LENGTH,
  STATE_INTERVAL_MS,
  encode,
  parseClientMessage,
  sanitizeName,
} from '../src/net/protocol.ts';
import type { ClientMessage, ErrorCode, ServerPayloads, ServerType } from '../src/net/protocol.ts';
import { Lobby } from '../src/net/room.ts';
import type { QuizBank, Room } from '../src/net/room.ts';
import type { RaceItem } from '../src/net/race-items.ts';

export interface MultiServerOptions {
  port: number;
  host: string;
  /** Built app to serve; null: WebSocket only (tests, `npm run dev` with the proxy). */
  distDir: string | null;
  items: readonly RaceItem[];
  /** Quiz categories (data/quiz/); none: quiz rooms cannot start. */
  quiz?: readonly QuizBank[];
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  /** Server clock (ms); injectable for tests. */
  now?: () => number;
  log?: (message: string) => void;
}

export interface MultiServer {
  port: number;
  close(): Promise<void>;
}

const DEFAULT_MAX_CONNECTIONS = 32;
const DEFAULT_MAX_PER_IP = 12;
/** Invalid messages tolerated on one socket before it is closed. */
const MAX_INVALID_MESSAGES = 10;
/** Messages refused by the rate limit before the socket is closed. */
const MAX_RATE_STRIKES = 3 * RATE_LIMIT_PER_SECOND;
const HEARTBEAT_MS = 10_000;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

interface Connection {
  socket: WebSocket;
  ip: string;
  playerId: string | null;
  limiter: RateLimiter;
  invalid: number;
  strikes: number;
  alive: boolean;
}

interface Player {
  id: string;
  token: string;
  name: string;
  connection: Connection | null;
  droppedAt: number | null;
}

function token(bytes = 18): string {
  return randomBytes(bytes).toString('hex');
}

/** Same host name as the page (any port): refuses pages of other sites opened in a player's browser. */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // not a browser (tests, command-line tools)
  try {
    const o = new URL(origin);
    const h = new URL(`http://${host ?? ''}`);
    return (o.protocol === 'http:' || o.protocol === 'https:') && o.hostname === h.hostname;
  } catch {
    return false;
  }
}

export function startMultiServer(opts: MultiServerOptions): Promise<MultiServer> {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? (() => {});
  const maxConnections = opts.maxConnections ?? DEFAULT_MAX_CONNECTIONS;
  const maxPerIp = opts.maxConnectionsPerIp ?? DEFAULT_MAX_PER_IP;
  let counter = 0;
  const lobby = new Lobby({ items: opts.items, quiz: opts.quiz ?? [], random: Math.random, newId: (prefix) => `${prefix}-${(++counter).toString(36)}-${token(3)}` });
  const players = new Map<string, Player>();
  const byToken = new Map<string, Player>();
  const connections = new Set<Connection>();
  const distDir = opts.distDir ? resolve(opts.distDir) : null;

  // ----- sending -----
  function send<K extends ServerType>(c: Connection | null | undefined, type: K, payload: ServerPayloads[K]): void {
    if (c && c.socket.readyState === c.socket.OPEN) c.socket.send(encode(type, payload));
  }

  function sendError(c: Connection, code: ErrorCode): void {
    send(c, 'error', { code, message: ERROR_MESSAGES[code] });
  }

  function toRoom<K extends ServerType>(room: Room, type: K, payload: ServerPayloads[K]): void {
    for (const p of room.view().players) send(players.get(p.id)?.connection, type, payload);
  }

  function snapshot(room: Room): void {
    const view = room.view();
    for (const p of view.players) send(players.get(p.id)?.connection, 'room:snapshot', { room: view, you: p.id });
  }

  /** What a player arriving (or coming back) needs to see the race (or the quiz) in progress. */
  function catchUp(c: Connection, room: Room): void {
    send(c, 'room:snapshot', { room: room.view(), you: c.playerId! });
    const game = room.quiz;
    if (game) {
      if (room.phase === 'countdown' || room.phase === 'racing') {
        send(c, 'quiz:start', { gameId: game.gameId, total: game.total, startAtServerMs: game.startAt });
        const q = game.questionView();
        if (q) send(c, 'quiz:question', q);
        for (const effect of game.effectsOf(c.playerId!)) send(c, 'quiz:joker_result', effect);
        const rev = game.revealView();
        if (rev) send(c, 'quiz:reveal', rev);
      } else if (room.phase === 'results') {
        const end = game.endView();
        if (end) send(c, 'quiz:end', end);
      }
      return;
    }
    if (room.phase === 'countdown' || room.phase === 'racing') {
      const cd = room.countdown();
      if (cd) send(c, 'race:countdown', cd);
      const st = room.raceState(now());
      if (st) send(c, 'race:state', st);
    } else if (room.phase === 'results') {
      const res = room.results(now());
      if (res) send(c, 'race:results', res);
    }
  }

  // ----- messages -----
  function handle(c: Connection, msg: ClientMessage): void {
    const t = now();
    if (msg.type === 'time:ping') {
      send(c, 'time:pong', { clientSentAt: msg.payload.clientSentAt, serverNow: t });
      return;
    }
    if (msg.type === 'hello') {
      hello(c, msg.payload.name, msg.payload.token);
      return;
    }
    const player = c.playerId ? players.get(c.playerId) : undefined;
    if (!player) return sendError(c, 'not_welcome');
    const room = lobby.roomOf(player.id);
    const done = (r: { ok: true } | { ok: false; code: ErrorCode }, target: Room | undefined = room) => {
      if (!r.ok) sendError(c, r.code);
      else if (target) snapshot(target);
    };
    switch (msg.type) {
      case 'room:list':
        send(c, 'room:list_result', { rooms: lobby.list() });
        return;
      case 'room:create': {
        const r = lobby.create(player.id, player.name, sanitizeName(msg.payload.name, ROOM_NAME_MAX_LENGTH)!, msg.payload.config);
        if (!r.ok) return sendError(c, r.code);
        log(`Salon « ${r.room.name} » ouvert par ${player.name}.`);
        snapshot(r.room);
        return;
      }
      case 'room:join': {
        const r = lobby.join(player.id, player.name, msg.payload.roomId);
        if (!r.ok) return sendError(c, r.code);
        snapshot(r.room);
        catchUp(c, r.room);
        return;
      }
      case 'room:leave': {
        if (!room) return sendError(c, 'not_in_room');
        const left = lobby.leave(player.id);
        send(c, 'room:snapshot', { room: null, you: player.id });
        if (left) snapshot(left);
        return;
      }
      case 'room:config':
        if (!room) return sendError(c, 'not_in_room');
        return done(room.configure(player.id, msg.payload.config));
      case 'room:host':
        if (!room) return sendError(c, 'not_in_room');
        return done(room.giveHost(player.id, msg.payload.playerId));
      case 'player:ready':
        if (!room) return sendError(c, 'not_in_room');
        return done(room.setReady(player.id, msg.payload.ready));
      case 'race:start': {
        if (!room) return sendError(c, 'not_in_room');
        const r = room.start(player.id, t);
        if (!r.ok) return sendError(c, r.code);
        snapshot(room);
        const game = room.quiz;
        if (game && room.view().itemId === null) {
          toRoom(room, 'quiz:start', { gameId: game.gameId, total: game.total, startAtServerMs: game.startAt });
          log(`Quiz lancé dans « ${room.name} » (${game.total} questions).`);
          return;
        }
        toRoom(room, 'race:countdown', room.countdown()!);
        log(`Course lancée dans « ${room.name} » (${room.view().itemId}).`);
        return;
      }
      case 'race:progress': {
        if (!room) return sendError(c, 'not_in_room');
        const r = room.progress(player.id, msg.payload.raceId, msg.payload.chars, t);
        // A late progress after the finish is normal (messages cross): not an error.
        if (!r.ok && r.code !== 'wrong_phase') sendError(c, r.code);
        return;
      }
      case 'race:finish': {
        if (!room) return sendError(c, 'not_in_room');
        const r = room.finish(player.id, msg.payload.raceId, msg.payload, t);
        if (!r.ok) return sendError(c, r.code);
        // Everyone sees the arrival at once (not at the next state).
        const st = room.raceState(t);
        if (st) toRoom(room, 'race:state', st);
        return;
      }
      case 'race:rematch':
        if (!room) return sendError(c, 'not_in_room');
        return done(room.rematch(player.id));
      case 'quiz:answer': {
        if (!room) return sendError(c, 'not_in_room');
        const { gameId, index } = msg.payload;
        const input = 'choice' in msg.payload ? { choice: msg.payload.choice } : { text: msg.payload.text };
        const r = room.quizAnswer(player.id, gameId, index, input, t);
        if (!r.ok) return sendError(c, r.code);
        // Everyone sees who has answered (not what); the reveal comes at the next tick.
        toRoom(room, 'quiz:answered', { gameId, index, answered: room.quiz!.answered() });
        return;
      }
      case 'quiz:joker': {
        if (!room) return sendError(c, 'not_in_room');
        const r = room.quizJoker(player.id, msg.payload.gameId, msg.payload.index, msg.payload.joker, t);
        if (!r.ok) return sendError(c, r.code);
        send(c, 'quiz:joker_result', r.effect);
        return;
      }
    }
  }

  function hello(c: Connection, rawName: string, tok: string | undefined): void {
    const name = sanitizeName(rawName);
    if (!name) return sendError(c, 'bad_name');
    // Coming back with the token (dropped connection, reloaded page): same player, same room.
    const known = tok ? byToken.get(tok) : undefined;
    if (known && (!c.playerId || c.playerId === known.id)) {
      if (known.connection && known.connection !== c) {
        known.connection.playerId = null;
        known.connection.socket.close(4000, 'Session reprise ailleurs');
      }
      known.connection = c;
      known.droppedAt = null;
      c.playerId = known.id;
      send(c, 'welcome', { playerId: known.id, token: known.token, serverNow: now(), resumed: true });
      const room = lobby.roomOf(known.id);
      if (room) {
        room.resume(known.id);
        snapshot(room);
        catchUp(c, room);
      } else {
        known.name = name;
        send(c, 'room:snapshot', { room: null, you: known.id });
      }
      return;
    }
    if (c.playerId) {
      // Second hello on the same socket: a new name, outside a room only.
      const p = players.get(c.playerId)!;
      if (lobby.roomOf(p.id)) return sendError(c, 'already_in_room');
      p.name = name;
      send(c, 'welcome', { playerId: p.id, token: p.token, serverNow: now(), resumed: false });
      return;
    }
    const player: Player = { id: `p-${token(6)}`, token: token(), name, connection: c, droppedAt: null };
    players.set(player.id, player);
    byToken.set(player.token, player);
    c.playerId = player.id;
    send(c, 'welcome', { playerId: player.id, token: player.token, serverNow: now(), resumed: false });
    send(c, 'room:snapshot', { room: null, you: player.id });
  }

  function forget(player: Player): void {
    players.delete(player.id);
    byToken.delete(player.token);
  }

  function disconnected(c: Connection): void {
    connections.delete(c);
    const player = c.playerId ? players.get(c.playerId) : undefined;
    if (!player || player.connection !== c) return;
    player.connection = null;
    player.droppedAt = now();
    const room = lobby.roomOf(player.id);
    if (room) {
      room.drop(player.id, player.droppedAt);
      snapshot(room);
    }
  }

  // ----- clock: race states, ends, expired players -----
  const ticker = setInterval(() => {
    const t = now();
    for (const { room, events } of lobby.tick(t)) {
      for (const e of events) {
        if (e.type === 'expired') {
          const p = players.get(e.playerId);
          if (p) forget(p);
        }
        if (e.type === 'question') {
          const q = room.quiz?.questionView();
          if (q) toRoom(room, 'quiz:question', q);
        }
        if (e.type === 'reveal') {
          const rev = room.quiz?.revealView();
          if (rev) toRoom(room, 'quiz:reveal', rev);
        }
        if (e.type === 'results') {
          const end = room.quiz?.endView();
          if (end) {
            toRoom(room, 'quiz:end', end);
            log(`Quiz terminé dans « ${room.name} ».`);
          } else {
            const res = room.results(t);
            if (res) toRoom(room, 'race:results', res);
            log(`Course terminée dans « ${room.name} ».`);
          }
        }
      }
      if (room.size > 0) snapshot(room);
    }
    for (const summary of lobby.list()) {
      const room = lobby.room(summary.id);
      const st = room?.raceState(t);
      if (room && st) toRoom(room, 'race:state', st);
    }
    // Dropped players outside any room: forgotten after the resume window.
    for (const p of players.values()) {
      if (!p.connection && p.droppedAt !== null && t - p.droppedAt >= RESUME_WINDOW_MS && !lobby.roomOf(p.id)) forget(p);
    }
  }, STATE_INTERVAL_MS);

  const heartbeat = setInterval(() => {
    for (const c of connections) {
      if (!c.alive) {
        c.socket.terminate();
        continue;
      }
      c.alive = false;
      c.socket.ping();
    }
  }, HEARTBEAT_MS);

  // ----- WebSocket -----
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES, perMessageDeflate: false });

  wss.on('connection', (socket: WebSocket, req: IncomingMessage) => {
    const ip = req.socket.remoteAddress ?? '?';
    const c: Connection = { socket, ip, playerId: null, limiter: new RateLimiter(RATE_LIMIT_PER_SECOND, now()), invalid: 0, strikes: 0, alive: true };
    const sameIp = [...connections].filter((x) => x.ip === ip).length;
    if (connections.size >= maxConnections || sameIp >= maxPerIp) {
      socket.send(encode('error', { code: 'server_full', message: ERROR_MESSAGES.server_full }));
      socket.close(1013, 'Serveur plein');
      return;
    }
    connections.add(c);
    socket.on('pong', () => {
      c.alive = true;
    });
    socket.on('message', (data: RawData, isBinary: boolean) => {
      if (!c.limiter.take(now())) {
        c.strikes++;
        if (c.strikes === 1 || c.strikes % RATE_LIMIT_PER_SECOND === 0) sendError(c, 'rate_limited');
        if (c.strikes > MAX_RATE_STRIKES) socket.close(1008, 'Trop de messages');
        return;
      }
      const parsed = isBinary ? null : parseClientMessage(data.toString());
      if (!parsed || !parsed.ok) {
        c.invalid++;
        sendError(c, parsed && !parsed.ok ? parsed.code : 'bad_message');
        if (c.invalid >= MAX_INVALID_MESSAGES) socket.close(1008, 'Messages invalides');
        return;
      }
      try {
        handle(c, parsed.message);
      } catch (err) {
        log(`Erreur interne : ${err instanceof Error ? err.message : String(err)}`);
      }
    });
    socket.on('close', () => disconnected(c));
    socket.on('error', () => socket.terminate());
  });

  // ----- HTTP: the built app -----
  function serveStatic(req: IncomingMessage, res: ServerResponse): void {
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
      return;
    }
    if (!distDir) {
      res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Serveur multijoueur : WebSocket seulement.');
      return;
    }
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400, headers).end();
      return;
    }
    if (path === '/ws') {
      res.writeHead(426, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('WebSocket attendu.');
      return;
    }
    let file = resolve(join(distDir, path));
    if (file !== distDir && !file.startsWith(distDir + sep)) {
      res.writeHead(403, headers).end();
      return;
    }
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      const stat = statSync(file);
      const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
      const cache = file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': cache });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).pipe(res);
    } catch {
      const missingBuild = path === '/' || path === '/index.html';
      res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end(missingBuild ? 'Application non construite : lance « npm run build » puis relance le serveur.' : 'Introuvable.');
    }
  }

  const http = createServer(serveStatic);
  http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== '/ws' || !originAllowed(req.headers.origin, req.headers.host)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  return new Promise((resolvePromise, reject) => {
    http.once('error', reject);
    http.listen(opts.port, opts.host, () => {
      http.off('error', reject);
      const address = http.address();
      const port = typeof address === 'object' && address ? address.port : opts.port;
      resolvePromise({
        port,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(ticker);
            clearInterval(heartbeat);
            for (const c of connections) c.socket.terminate();
            wss.close();
            http.close(() => done());
            http.closeAllConnections();
          }),
      });
    });
  });
}
