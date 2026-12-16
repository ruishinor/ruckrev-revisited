// Optional dedicated game server. Runs the exact same Host as the browser.
// Use it when you want rooms that do not depend on the creator's tab staying
// open, or peer-to-peer WebRTC is blocked on your players' networks.
//
//   npm run server            (PORT defaults to 8787)
//   build the client with VITE_GAME_SERVER_URL=wss://your-server.example
//
// Deploy anywhere that runs a long-lived Node process (Render, Fly.io,
// Railway, a VPS). Vercel Functions are not suitable: rooms keep in-memory
// state and need every player on the same instance.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { HOST_TICK_HZ } from '../src/shared/constants';
import { Host, type HostConn } from '../src/shared/host';
import type { ClientMsg } from '../src/shared/protocol';

const PORT = Number(process.env.PORT) || 8787;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 200;

interface Room {
  host: Host;
  emptyFor: number;
}
const rooms = new Map<string, Room>();

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`RUCK RUSH game server OK (${rooms.size} rooms)\n`);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });

wss.on('connection', (ws: WebSocket, req) => {
  const origin = req.headers.origin || '';
  if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(origin)) {
    ws.close(1008, 'origin not allowed');
    return;
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const create = url.searchParams.get('create') === '1';
  let room = rooms.get(code);
  if (!room) {
    if (!create || code.length < 4 || rooms.size >= MAX_ROOMS) {
      ws.send(JSON.stringify({ t: 'err', code: 'notfound', msg: `Room ${code} wasn't found. Check the code, or the host may have left.` }));
      ws.close();
      return;
    }
    // ?dur= short rounds are for automated tests only
    const testDur = process.env.ALLOW_TEST_DURATION === '1' ? Number(url.searchParams.get('dur')) || undefined : undefined;
    room = { host: new Host({ room: code, durationSec: testDur }), emptyFor: 0 };
    rooms.set(code, room);
  }
  const r = room;
  const id = 'w-' + randomBytes(6).toString('hex');
  const conn: HostConn = {
    id,
    send: (m) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    },
    close: () => ws.close(),
  };
  r.host.attach(conn);
  // simple flood protection: 80 messages per second
  let tokens = 80;
  const refill = setInterval(() => (tokens = 80), 1000);
  ws.on('message', (data) => {
    if (--tokens < 0) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data)) as ClientMsg;
    } catch {
      return;
    }
    r.host.handle(id, msg);
  });
  ws.on('close', () => {
    clearInterval(refill);
    r.host.detach(id);
  });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const elapsed = Math.min(0.5, (now - last) / 1000);
  last = now;
  const step = 1 / HOST_TICK_HZ;
  for (const [code, room] of rooms) {
    let dt = elapsed;
    while (dt > step * 0.5) {
      room.host.tick(Math.min(step, dt));
      dt -= step;
    }
    if (room.host.memberCount === 0) {
      room.emptyFor += dt;
      if (room.emptyFor > 60) rooms.delete(code);
    } else room.emptyFor = 0;
  }
}, 1000 / HOST_TICK_HZ);

server.listen(PORT, () => console.log(`RUCK RUSH game server listening on :${PORT}`));
