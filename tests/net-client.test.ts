// The browser client (src/net/client.ts) against the real server, with `ws` as the socket.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startMultiServer } from '../server/multi-server.ts';
import type { MultiServer } from '../server/multi-server.ts';
import { MultiClient, defaultSocketUrl } from '../src/net/client.ts';
import type { SocketLike } from '../src/net/client.ts';
import { DEFAULT_RACE_CONFIG } from '../src/net/protocol.ts';
import type { ServerMessage, ServerPayloads, ServerType } from '../src/net/protocol.ts';

let server: MultiServer;
const sockets: WebSocket[] = [];
const clients: MultiClient[] = [];
const items = [{ id: 'php-a', family: 'code' as const, source: 'php', tags: ['ecole'], difficulty: 1, length: 20 }];

beforeAll(async () => {
  server = await startMultiServer({ port: 0, host: '127.0.0.1', distDir: null, items });
});

afterAll(async () => {
  for (const c of clients) c.close();
  await server.close();
});

function client(name: string): { c: MultiClient; inbox: ServerMessage[] } {
  const inbox: ServerMessage[] = [];
  const c = new MultiClient({
    url: `ws://127.0.0.1:${server.port}/ws`,
    name,
    socket: (url) => {
      const ws = new WebSocket(url);
      sockets.push(ws);
      return ws as unknown as SocketLike;
    },
  });
  c.onMessage((m) => inbox.push(m));
  clients.push(c);
  return { c, inbox };
}

async function until<T>(fn: () => T | undefined | null | false, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('délai dépassé');
    await new Promise((r) => setTimeout(r, 20));
  }
}

function last<K extends ServerType>(inbox: ServerMessage[], type: K, ok: (p: ServerPayloads[K]) => boolean = () => true): ServerPayloads[K] | undefined {
  return [...inbox].reverse().find((m) => m.type === type && ok(m.payload as ServerPayloads[K]))?.payload as ServerPayloads[K] | undefined;
}

describe('MultiClient', () => {
  it('builds the socket address of the page', () => {
    expect(defaultSocketUrl({ protocol: 'http:', host: '192.168.1.20:4173' })).toBe('ws://192.168.1.20:4173/ws');
    expect(defaultSocketUrl({ protocol: 'https:', host: 'x' })).toBe('wss://x/ws');
  });

  it('says hello, measures the clock and reconnects with its token after a drop', async () => {
    const { c, inbox } = client('Alice');
    await until(() => c.state === 'open');
    const id = c.playerId;
    await until(() => c.clock.sampleCount >= 3);
    expect(Math.abs(c.serverNow() - Date.now())).toBeLessThan(200);
    c.send('room:create', { name: 'Salle', config: DEFAULT_RACE_CONFIG });
    const room = await until(() => last(inbox, 'room:snapshot', (p) => p.room !== null)?.room);

    // The network drops: the client comes back as the same player, in the same room.
    const states: string[] = [];
    c.onState((s) => states.push(s));
    sockets.at(-1)!.terminate();
    await until(() => states.includes('reconnecting'));
    await until(() => c.state === 'open' && last(inbox, 'welcome', (w) => w.resumed));
    expect(c.playerId).toBe(id);
    expect(last(inbox, 'room:snapshot')?.room?.id).toBe(room.id);
  });

  it('sends progress at most 10 times per second, the last value always', async () => {
    const { c } = client('Bob');
    await until(() => c.state === 'open');
    const sent: string[] = [];
    const ws = sockets.at(-1)!;
    const original = ws.send.bind(ws);
    ws.send = ((data: string) => {
      if (data.includes('race:progress')) sent.push(data);
      original(data);
    }) as typeof ws.send;
    for (let i = 1; i <= 20; i++) c.progress('race-1', i);
    expect(sent).toHaveLength(1);
    await until(() => sent.length === 2);
    expect(JSON.parse(sent[1]).payload.chars).toBe(20);
  });

  it('gives up after a final close code, without looping', async () => {
    const { c } = client('Carl');
    await until(() => c.state === 'open');
    sockets.at(-1)!.close(1008, 'Messages invalides');
    // A client-side close with 1008: the client does not reconnect.
    await until(() => c.state === 'closed');
    expect(c.closeReason).toBe('Messages invalides');
  });
});
