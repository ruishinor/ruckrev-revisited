// Connection layer. The same Host runs in three places:
//  - solo: in this tab, connected through an in-memory link
//  - P2P room: in the room creator's tab; friends connect over WebRTC (PeerJS)
//  - dedicated server: in the optional Node WebSocket server (VITE_GAME_SERVER_URL)

import { HOST_TICK_HZ, PEER_PREFIX, ROOM_CODE_ALPHABET } from '../shared/constants';
import { Host, type HostConn } from '../shared/host';
import type { ClientMsg, ServerMsg } from '../shared/protocol';

export type NetRole = 'solo' | 'host' | 'guest';
export type NetStatus = { kind: 'connecting' | 'ready' | 'error' | 'closed'; msg?: string };

interface Link {
  send(msg: ClientMsg): void;
  close(): void;
}

export function makeRoomCode(): string {
  let s = '';
  const a = ROOM_CODE_ALPHABET;
  const buf = new Uint32Array(5);
  crypto.getRandomValues(buf);
  for (let i = 0; i < 5; i++) s += a[buf[i] % a.length];
  return s;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);
}

function randomId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const params = new URLSearchParams(location.search);
const serverUrl: string = params.get('server') || (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) || '';
const testDuration = Number(params.get('dur')) || undefined;

function peerOptions(): Record<string, unknown> {
  const custom = params.get('peer');
  if (!custom) return { debug: 1 };
  const [host, port] = custom.split(':');
  return { host, port: Number(port) || 9000, path: '/', secure: false, debug: 1, config: { iceServers: [] } };
}

/** Drives a Host at a fixed rate; uses a worker timer so it keeps going in background tabs. */
class HostRunner {
  private last = performance.now();
  private timer = 0;
  private worker: Worker | null = null;
  paused = false;
  constructor(public host: Host) {
    try {
      this.worker = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = () => this.pump();
      this.worker.onerror = () => this.fallback();
      this.worker.postMessage({ hz: HOST_TICK_HZ });
    } catch {
      this.fallback();
    }
  }
  private fallback() {
    this.worker?.terminate();
    this.worker = null;
    if (!this.timer) this.timer = window.setInterval(() => this.pump(), 1000 / HOST_TICK_HZ);
  }
  pump() {
    const now = performance.now();
    let dt = Math.min(2, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) return;
    const step = 1 / HOST_TICK_HZ;
    while (dt > step * 0.5) {
      const d = Math.min(step, dt);
      this.host.tick(d);
      dt -= d;
    }
  }
  stop() {
    window.clearInterval(this.timer);
    this.worker?.postMessage({ stop: true });
    this.worker?.terminate();
    this.worker = null;
  }
}

export class Net {
  role: NetRole;
  room = '';
  myId = '';
  readonly sid: string;
  onMessage: (m: ServerMsg) => void = () => undefined;
  onStatus: (s: NetStatus) => void = () => undefined;
  private link: Link | null = null;
  private runner: HostRunner | null = null;
  private peer: import('peerjs').Peer | null = null;
  private closed = false;
  readonly usesServer: boolean;

  private constructor(role: NetRole) {
    this.role = role;
    this.usesServer = role !== 'solo' && !!serverUrl;
    let sid = sessionStorage.getItem('rr_sid');
    if (!sid) {
      sid = randomId();
      sessionStorage.setItem('rr_sid', sid);
    }
    this.sid = sid;
  }

  get host(): Host | null {
    return this.runner?.host ?? null;
  }

  /** Solo only: freeze the simulation while the pause menu is open. */
  setPaused(on: boolean) {
    if (this.role === 'solo' && this.runner) this.runner.paused = on;
  }

  private deliver(m: ServerMsg) {
    if (this.closed) return;
    if (m.t === 'welcome') {
      this.myId = m.id;
      this.room = m.room;
    }
    this.onMessage(m);
  }

  send(msg: ClientMsg) {
    this.link?.send(msg);
  }

  /** In-memory link from this tab to a local Host. */
  private attachLocal(host: Host) {
    const id = 'local-' + randomId();
    const conn: HostConn = {
      id,
      send: (m) => {
        const copy = JSON.parse(JSON.stringify(m)) as ServerMsg;
        queueMicrotask(() => this.deliver(copy));
      },
      close: () => undefined,
    };
    host.attach(conn);
    this.link = {
      send: (msg) => {
        const copy = JSON.parse(JSON.stringify(msg)) as ClientMsg;
        queueMicrotask(() => host.handle(id, copy));
      },
      close: () => host.detach(id),
    };
  }

  static solo(): Net {
    const net = new Net('solo');
    const host = new Host({ room: 'SOLO', solo: true, durationSec: testDuration });
    net.runner = new HostRunner(host);
    net.room = 'SOLO';
    net.attachLocal(host);
    queueMicrotask(() => net.onStatus({ kind: 'ready' }));
    return net;
  }

  static async createRoom(onStatus: (s: NetStatus) => void): Promise<Net> {
    const net = new Net('host');
    net.onStatus = onStatus;
    if (net.usesServer) {
      await net.connectServer(makeRoomCode(), true);
      return net;
    }
    onStatus({ kind: 'connecting', msg: 'Opening your room…' });
    const { Peer } = await import('peerjs');
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = makeRoomCode();
      const ok = await new Promise<boolean>((resolve) => {
        const peer = new Peer(PEER_PREFIX + code, peerOptions());
        const timeout = window.setTimeout(() => {
          peer.destroy();
          resolve(false);
        }, 12000);
        peer.on('open', () => {
          window.clearTimeout(timeout);
          net.peer = peer;
          net.room = code;
          const host = new Host({ room: code, durationSec: testDuration });
          net.runner = new HostRunner(host);
          net.attachLocal(host);
          peer.on('connection', (dc) => net.acceptGuest(dc));
          peer.on('disconnected', () => {
            if (!net.closed) window.setTimeout(() => !net.closed && !peer.destroyed && peer.reconnect(), 1000);
          });
          resolve(true);
        });
        peer.on('error', (err: { type?: string }) => {
          window.clearTimeout(timeout);
          if (net.peer === peer) {
            if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
              onStatus({ kind: 'error', msg: 'Lost the matchmaking connection. New friends may not be able to join.' });
            }
            return;
          }
          peer.destroy();
          resolve(false);
        });
      });
      if (ok) {
        onStatus({ kind: 'ready' });
        return net;
      }
    }
    throw new Error('Could not open a room. Check your connection and try again, or play solo.');
  }

  private acceptGuest(dc: import('peerjs').DataConnection) {
    const host = this.host;
    if (!host) return;
    const id = 'p-' + randomId();
    let attached = false;
    const conn: HostConn = {
      id,
      send: (m) => {
        if (dc.open) {
          try {
            dc.send(JSON.stringify(m));
          } catch {
            /* channel closing */
          }
        }
      },
      close: () => window.setTimeout(() => dc.close(), 100),
    };
    const attach = () => {
      if (attached) return;
      attached = true;
      host.attach(conn);
    };
    dc.on('open', attach);
    if (dc.open) attach();
    dc.on('data', (d) => {
      if (!attached) attach();
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(d)) as ClientMsg;
      } catch {
        return;
      }
      host.handle(id, msg);
    });
    const gone = () => {
      if (attached) host.detach(id);
      attached = false;
    };
    dc.on('close', gone);
    dc.on('error', gone);
  }

  static async joinRoom(code: string, onStatus: (s: NetStatus) => void): Promise<Net> {
    const net = new Net('guest');
    net.onStatus = onStatus;
    net.room = code;
    if (net.usesServer) {
      await net.connectServer(code, false);
      return net;
    }
    onStatus({ kind: 'connecting', msg: `Finding room ${code}…` });
    const { Peer } = await import('peerjs');
    await new Promise<void>((resolve, reject) => {
      const peer = new Peer(peerOptions());
      net.peer = peer;
      let done = false;
      const fail = (msg: string) => {
        if (done) {
          if (!net.closed) onStatus({ kind: 'closed', msg });
          return;
        }
        done = true;
        window.clearTimeout(timeout);
        peer.destroy();
        reject(new Error(msg));
      };
      const timeout = window.setTimeout(
        () => fail(`Couldn't reach room ${code}. Ask the host to keep the game open on their screen, then try again.`),
        20000,
      );
      peer.on('error', (err: { type?: string }) => {
        if (err.type === 'peer-unavailable') fail(`Room ${code} wasn't found. Check the code, or the host may have left.`);
        else if (!done) fail('Connection problem. Check your network and try again.');
      });
      peer.on('open', () => {
        const dc = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'raw' });
        dc.on('open', () => {
          if (done) return;
          done = true;
          window.clearTimeout(timeout);
          net.link = {
            send: (m) => {
              if (dc.open) {
                try {
                  dc.send(JSON.stringify(m));
                } catch {
                  /* closing */
                }
              }
            },
            close: () => dc.close(),
          };
          onStatus({ kind: 'ready' });
          resolve();
        });
        dc.on('data', (d) => {
          let msg: ServerMsg;
          try {
            msg = JSON.parse(String(d)) as ServerMsg;
          } catch {
            return;
          }
          net.deliver(msg);
        });
        dc.on('close', () => {
          if (!net.closed) onStatus({ kind: 'closed', msg: 'The host left the room.' });
        });
        dc.on('error', () => fail('Connection to the host failed.'));
      });
    });
    return net;
  }

  private connectServer(code: string, create: boolean): Promise<void> {
    this.onStatus({ kind: 'connecting', msg: create ? 'Opening your room…' : `Finding room ${code}…` });
    return new Promise((resolve, reject) => {
      const base = serverUrl.replace(/\/$/, '');
      const ws = new WebSocket(`${base}/ws?room=${encodeURIComponent(code)}${create ? '&create=1' : ''}${testDuration ? `&dur=${testDuration}` : ''}`);
      let open = false;
      const timeout = window.setTimeout(() => {
        if (!open) {
          ws.close();
          reject(new Error('The game server did not answer. Try again shortly.'));
        }
      }, 12000);
      ws.onopen = () => {
        open = true;
        window.clearTimeout(timeout);
        this.room = code;
        this.link = {
          send: (m) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m)),
          close: () => ws.close(),
        };
        this.onStatus({ kind: 'ready' });
        resolve();
      };
      ws.onmessage = (ev) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMsg;
        } catch {
          return;
        }
        if (msg.t === 'err' && msg.code === 'notfound' && !open) {
          reject(new Error(msg.msg));
          return;
        }
        this.deliver(msg);
      };
      ws.onerror = () => {
        if (!open) {
          window.clearTimeout(timeout);
          reject(new Error('Could not reach the game server.'));
        }
      };
      ws.onclose = () => {
        if (open && !this.closed) this.onStatus({ kind: 'closed', msg: 'Disconnected from the game server.' });
      };
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.link?.close();
    } catch {
      /* ignore */
    }
    this.runner?.stop();
    this.runner = null;
    try {
      this.peer?.destroy();
    } catch {
      /* ignore */
    }
    this.peer = null;
  }
}
