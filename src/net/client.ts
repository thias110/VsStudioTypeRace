// WebSocket client of the multiplayer page: hello, clock pings, reconnection with the token,
// throttled progress. Works with the browser WebSocket or the `ws` package (tests).
import { ClockSync, clockSample } from './live.ts';
import { PROGRESS_INTERVAL_MS, RESUME_WINDOW_MS, encode, parseServerMessage } from './protocol.ts';
import type { ClientPayloads, ClientType, ServerMessage } from './protocol.ts';

/** The part of the WebSocket API the client uses (browser WebSocket and `ws` both have it). */
export interface SocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string) => SocketLike;

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface MultiClientOptions {
  url: string;
  name: string;
  socket?: SocketFactory;
  /** Local monotonic clock in ms (performance.timeOrigin + performance.now() in the browser). */
  now?: () => number;
}

const OPEN = 1;
/** Waits between reconnection attempts: about RESUME_WINDOW_MS in total, then give up. */
export const RECONNECT_DELAYS_MS = [500, 1000, 2000, 3000, 4000, 4000];
const PINGS_AT_START = 4;
const PING_SPACING_MS = 150;
const PING_REFRESH_MS = 10_000;
/** Close codes after which reconnecting is pointless. */
const FINAL_CODES = new Set([1008, 1009, 1013, 4000]);

export function defaultSocketUrl(loc: { protocol: string; host: string }): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}

function defaultNow(): number {
  return performance.timeOrigin + performance.now();
}

export class MultiClient {
  readonly clock = new ClockSync(5);
  state: ConnectionState = 'connecting';
  playerId: string | null = null;
  /** Why the connection ended for good (state 'closed'). */
  closeReason = '';
  private token: string | undefined;
  private name: string;
  private socket: SocketLike | null = null;
  private attempt = 0;
  private stopped = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private messageListeners = new Set<(m: ServerMessage) => void>();
  private stateListeners = new Set<(s: ConnectionState) => void>();
  private lastProgress = { at: -Infinity, raceId: '', chars: -1 };
  private pendingProgress: { raceId: string; chars: number } | null = null;
  private readonly url: string;
  private readonly factory: SocketFactory;
  readonly now: () => number;

  constructor(opts: MultiClientOptions) {
    this.url = opts.url;
    this.name = opts.name;
    this.factory = opts.socket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.now = opts.now ?? defaultNow;
    this.open();
  }

  onMessage(listener: (m: ServerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onState(listener: (s: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** Server time now, from the measured clock offset. */
  serverNow(): number {
    return this.clock.toServer(this.now());
  }

  send<K extends ClientType>(type: K, payload: ClientPayloads[K]): boolean {
    if (!this.socket || this.socket.readyState !== OPEN) return false;
    this.socket.send(encode(type, payload));
    return true;
  }

  /** Progress at most every PROGRESS_INTERVAL_MS; the last value is always sent. */
  progress(raceId: string, chars: number): void {
    if (raceId === this.lastProgress.raceId && chars === this.lastProgress.chars) return;
    const wait = this.lastProgress.at + PROGRESS_INTERVAL_MS - this.now();
    if (wait <= 0) {
      this.flushProgress(raceId, chars);
      return;
    }
    const scheduled = this.pendingProgress !== null;
    this.pendingProgress = { raceId, chars };
    if (!scheduled) {
      this.later(() => {
        const p = this.pendingProgress;
        this.pendingProgress = null;
        if (p) this.flushProgress(p.raceId, p.chars);
      }, wait);
    }
  }

  private flushProgress(raceId: string, chars: number): void {
    if (this.send('race:progress', { raceId, chars })) this.lastProgress = { at: this.now(), raceId, chars };
  }

  /** Changes the name (outside a room) by saying hello again. */
  rename(name: string): void {
    this.name = name;
    this.send('hello', { name, ...(this.token ? { token: this.token } : {}) });
  }

  close(): void {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.socket?.close(1000, 'Page quittée');
    this.setState('closed');
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private setState(s: ConnectionState): void {
    if (this.state === s) return;
    this.state = s;
    for (const l of this.stateListeners) l(s);
  }

  private ping(): void {
    this.send('time:ping', { clientSentAt: this.now() });
  }

  private open(): void {
    let socket: SocketLike;
    try {
      socket = this.factory(this.url);
    } catch {
      this.retry('');
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      this.attempt = 0;
      this.send('hello', { name: this.name, ...(this.token ? { token: this.token } : {}) });
    };
    socket.onmessage = (ev) => this.receive(ev.data);
    socket.onerror = () => {};
    socket.onclose = (ev) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (this.stopped) return;
      if (FINAL_CODES.has(ev.code)) {
        this.closeReason = ev.reason || 'Connexion fermée par le serveur.';
        this.setState('closed');
        return;
      }
      this.retry(ev.reason);
    };
  }

  private retry(reason: string): void {
    if (this.stopped) return;
    if (this.attempt >= RECONNECT_DELAYS_MS.length) {
      this.closeReason = reason || 'Le serveur ne répond plus.';
      this.setState('closed');
      return;
    }
    this.setState(this.playerId ? 'reconnecting' : 'connecting');
    this.later(() => this.open(), RECONNECT_DELAYS_MS[this.attempt++]);
  }

  private receive(data: unknown): void {
    const parsed = parseServerMessage(typeof data === 'string' ? data : String(data));
    if (!parsed.ok) return;
    const msg = parsed.message;
    if (msg.type === 'welcome') {
      this.playerId = msg.payload.playerId;
      this.token = msg.payload.token;
      this.setState('open');
      // A few quick pings (the shortest round trip wins), then one every 10 s. The welcome
      // itself is not a sample: its sending time is unknown.
      for (let i = 0; i < PINGS_AT_START; i++) this.later(() => this.ping(), i * PING_SPACING_MS);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.ping(), PING_REFRESH_MS);
    } else if (msg.type === 'time:pong') {
      this.clock.add(clockSample(msg.payload.clientSentAt, msg.payload.serverNow, this.now()));
    }
    for (const l of this.messageListeners) l(msg);
  }
}

/** Seconds a dropped player has to come back (shown in the page). */
export const RESUME_SECONDS = Math.round(RESUME_WINDOW_MS / 1000);
