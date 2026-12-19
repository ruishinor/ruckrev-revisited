// Authoritative match host. Runs in the hosting player's browser (solo and
// peer-to-peer rooms) or inside the optional Node WebSocket server.
// Humans move their own avatar (client-authoritative movement, validated
// here); everything that scores or changes state is decided here.

import {
  BLISTER_FIX_SECONDS,
  BUDDY_BODY_LB,
  BURPEE_SECONDS,
  CADRE_BONUS,
  CARRY_LOW_STAMINA,
  CARRY_RADIUS,
  CHECKPOINT_BONUS,
  CHECKPOINT_RADIUS,
  COUNTDOWN_SECONDS,
  ELECTRO_RESPAWN,
  ELECTRO_SECONDS,
  ELECTRO_STAMINA,
  FINAL_PUSH_SECONDS,
  FLAG_CATCH_RADIUS,
  FLAG_DOWN_PENALTY,
  FLAG_FALL_SECONDS,
  FLAG_PASS_RADIUS,
  FLAG_SAVE_BONUS,
  FLAG_SCORE_MUL,
  HACK_MILES,
  HACK_SECONDS,
  HOTSPOT_FIX_BONUS,
  HOTSPOT_FIX_SECONDS,
  HOTSPOT_SECONDS,
  LAP_BONUS,
  MATCH_SECONDS,
  MAX_PLAYERS,
  MI_PER_UNIT,
  PICKUP_RADIUS,
  PROTOCOL_VERSION,
  RUCKER_VARIANTS,
  STAMINA_MAX,
  STREAK_MAX_LEVEL,
  STREAK_STEP_BONUS,
  STREAK_STEP_SECONDS,
  STREAK_STILL_GRACE,
  SURGE_SECONDS,
  type Unit,
  WATER_RESPAWN,
  WALK_SPEED,
  WATER_STAMINA,
} from './constants';
import { packLb } from './format';
import { clamp, dist2, mulberry32, segDist } from './math';
import { MAX_SPEED, type Mover, type MoverMods, makeMover, stepMover } from './physics';
import {
  C_BONK,
  C_FIXING,
  type CadreState,
  type CadreType,
  type ClientMsg,
  emptyStats,
  F_BLISTER,
  F_BONK,
  F_CARRIED,
  F_CARRYING,
  F_ELECTRO,
  F_FIXING,
  F_FLAG,
  F_FROZEN,
  F_GONE,
  F_HOTSPOT,
  F_MOVING,
  F_SPRINT,
  F_SURGE,
  F_WET,
  type GameEvent,
  type LobbyPlayer,
  type Mode,
  type Phase,
  type PlayerStats,
  type ResultRow,
  type ScoreBreakdown,
  type ServerMsg,
  type SnapFlag,
  type SnapPlayer,
  type StartPlayer,
  r1,
  r2,
} from './protocol';
import { type BotBrain, botThink, makeBrain } from './bots';
import { TERRAIN, type PickupKind, type World, getWorld } from './world';

export interface HostConn {
  id: string;
  send(msg: ServerMsg): void;
  close(): void;
}

interface Member {
  id: string;
  conn: HostConn;
  sid: string;
  name: string;
  w: number;
  unit: Unit;
  ready: boolean;
  waiting: boolean;
  hello: boolean;
  joinedAt: number;
}

export interface HPlayer {
  n: number;
  id: string;
  sid: string;
  name: string;
  team: number;
  bot: boolean;
  lb: number;
  unit: Unit;
  w: number;
  skin: number;
  m: Mover;
  prevX: number;
  prevZ: number;
  pending: { x: number; z: number; h: number; v: number; s: number; f: number } | null;
  sinceState: number;
  connId: string | null;
  gone: boolean;
  hotspot: boolean;
  hotT: number;
  blister: boolean;
  fixing: boolean;
  fixProg: number;
  electroT: number;
  surgeT: number;
  frozenT: number;
  carrying: number;
  carriedBy: number;
  bonked: boolean;
  streakT: number;
  stillT: number;
  streakLvl: number;
  score: number;
  distU: number;
  cpNext: number;
  cpCount: number;
  laps: number;
  forcedHotAt: number;
  passCd: number;
  stats: PlayerStats;
  bd: ScoreBreakdown;
  brain: BotBrain | null;
  /** distU when the current time hack began. */
  hackFrom: number;
  cadreDone: boolean;
}

export interface HFlag {
  team: number;
  state: 0 | 1 | 2;
  carrier: number;
  x: number;
  z: number;
  fallT: number;
}

export interface HPickup {
  id: number;
  k: PickupKind;
  x: number;
  z: number;
  active: boolean;
  respawnT: number;
  name?: string;
}

interface CadreRun {
  state: CadreState;
  type: CadreType;
  start: number;
  huddle: Map<number, number>;
  resolved: boolean;
}

export interface HostOptions {
  room: string;
  durationSec?: number;
  seed?: number;
  /** Force bots on regardless of lobby setting (solo). */
  solo?: boolean;
}

const BOT_NAMES = [
  'Pack Mule',
  'Iron Ingrid',
  'Trail Tom',
  'Sandbag Sam',
  'Mud Mike',
  'Hill Hilde',
  'Gritty Greta',
  'Steady Eddie',
  'Fjell Frida',
  'Boots Bjørn',
  'Strap Sally',
  'Grit Gunnar',
  'Blister Bo',
  'Ridge Rita',
];

/** Trail distance of a cadre time hack, in world units. */
const HACK_UNITS = HACK_MILES / MI_PER_UNIT;

const CADRE_TEXT: Record<CadreType, string> = {
  race: "TIME HACK: Next mile under 13:30. Shuffle, don't run!",
  gold: 'GOLD RUSH: Golden plates on the course. x2 points!',
  huddle: 'TEAM HUDDLE: Close in on your flag and hold it together!',
};

export function cleanName(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return s || 'Rucker';
}

export class Host {
  readonly room: string;
  readonly world: World;
  mode: Mode = 'team';
  botsOn = true;
  phase: Phase = 'lobby';
  ownerId: string | null = null;
  readonly duration: number;
  private solo: boolean;
  private members = new Map<string, Member>();
  players: HPlayer[] = [];
  flags: HFlag[] = [];
  pickups: HPickup[] = [];
  time = 0;
  private countdown = 0;
  private events: GameEvent[] = [];
  private rng: () => number;
  private cadreSchedule: { at: number; type: CadreType }[] = [];
  cadre: CadreRun | null = null;
  private surgeSchedule: number[] = [];
  private finalAnnounced = false;
  private lobbyBeat = 0;
  private nextN = 0;

  constructor(opts: HostOptions) {
    this.room = opts.room;
    this.world = getWorld();
    this.duration = opts.durationSec ?? MATCH_SECONDS;
    this.solo = !!opts.solo;
    this.rng = mulberry32(opts.seed ?? (Date.now() & 0xffffffff));
  }

  get memberCount(): number {
    return this.members.size;
  }

  get isFinalPush(): boolean {
    return this.phase === 'playing' && this.time >= this.duration - FINAL_PUSH_SECONDS;
  }

  // ---------------------------------------------------------------------------
  // Connections

  attach(conn: HostConn): void {
    if (this.members.size >= MAX_PLAYERS) {
      conn.send({ t: 'err', code: 'full', msg: 'This room is full (8 ruckers max).' });
      conn.close();
      return;
    }
    const m: Member = {
      id: conn.id,
      conn,
      sid: '',
      name: 'Rucker',
      w: 1,
      unit: 'lb',
      ready: false,
      waiting: false,
      hello: false,
      joinedAt: Date.now(),
    };
    this.members.set(conn.id, m);
  }

  detach(connId: string): void {
    const m = this.members.get(connId);
    if (!m) return;
    this.members.delete(connId);
    const p = this.players.find((q) => q.connId === connId);
    if (p && (this.phase === 'playing' || this.phase === 'countdown')) {
      p.gone = true;
      p.connId = null;
      this.releaseCarry(p);
      this.dropFlagIfCarrier(p);
      this.events.push({ k: 'left', n: p.n });
    }
    if (this.ownerId === connId) {
      const next = [...this.members.values()].filter((x) => x.hello).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      this.ownerId = next ? next.id : null;
    }
    this.broadcastLobby();
  }

  handle(connId: string, msg: ClientMsg): void {
    const m = this.members.get(connId);
    if (!m || !msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello':
        return this.onHello(m, msg);
      case 'ping':
        m.conn.send({ t: 'pong', c: msg.c, h: Date.now() });
        return;
    }
    if (!m.hello) return;
    switch (msg.t) {
      case 'set':
        if (msg.name !== undefined) m.name = this.uniqueName(m, cleanName(msg.name));
        if (msg.w !== undefined) m.w = clamp(Math.round(Number(msg.w) || 0), 0, 3);
        if (msg.unit === 'lb' || msg.unit === 'kg') m.unit = msg.unit;
        if (msg.ready !== undefined) m.ready = !!msg.ready;
        this.broadcastLobby();
        return;
      case 'cfg':
        if (connId !== this.ownerId || (this.phase !== 'lobby' && this.phase !== 'results')) return;
        if (msg.mode === 'team' || msg.mode === 'rivals') this.mode = msg.mode;
        if (msg.bots !== undefined) this.botsOn = !!msg.bots;
        this.broadcastLobby();
        return;
      case 'go':
        if (connId !== this.ownerId) return;
        if (this.phase === 'lobby' || this.phase === 'results') this.startMatch();
        return;
      case 'again':
        if (connId !== this.ownerId || this.phase !== 'results') return;
        this.phase = 'lobby';
        this.broadcastLobby();
        return;
      case 'st':
        return this.onState(m, msg);
      case 'act':
        return this.onAct(m, msg.a);
    }
  }

  /** Two players called "Rucker" become "Rucker" and "Rucker 2". */
  private uniqueName(m: Member, name: string): string {
    const taken = new Set([...this.members.values()].filter((o) => o !== m && o.hello).map((o) => o.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; i < 20; i++) {
      const candidate = `${name.slice(0, 13)} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return name;
  }

  private onHello(m: Member, msg: Extract<ClientMsg, { t: 'hello' }>) {
    if (msg.v !== PROTOCOL_VERSION) {
      m.conn.send({ t: 'err', code: 'version', msg: 'Game version mismatch. Refresh the page to update.' });
      m.conn.close();
      return;
    }
    m.hello = true;
    m.name = this.uniqueName(m, cleanName(msg.name));
    m.w = clamp(Math.round(Number(msg.w) || 0), 0, 3);
    m.unit = msg.unit === 'kg' ? 'kg' : 'lb';
    m.sid = String(msg.sid || '').slice(0, 40);
    if (!this.ownerId) this.ownerId = m.id;
    m.conn.send({ t: 'welcome', id: m.id, room: this.room, v: PROTOCOL_VERSION, host: m.id === this.ownerId });
    if (this.phase === 'playing' || this.phase === 'countdown') {
      // Resume a dropped connection if this session already has a rucker.
      const p = m.sid ? this.players.find((q) => q.sid === m.sid && !q.bot) : undefined;
      if (p) {
        p.connId = m.id;
        p.gone = false;
        m.waiting = false;
        m.conn.send(this.startMsg(p.n, Math.max(0, this.countdown)));
      } else {
        m.waiting = true;
      }
    }
    this.broadcastLobby();
  }

  private onState(m: Member, msg: Extract<ClientMsg, { t: 'st' }>) {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    const p = this.players.find((q) => q.connId === m.id);
    if (!p) return;
    const nums = [msg.x, msg.z, msg.h, msg.v, msg.s, msg.f];
    if (!nums.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
    p.pending = {
      x: clamp(msg.x, -this.world.playHalf, this.world.playHalf),
      z: clamp(msg.z, -this.world.playHalf, this.world.playHalf),
      h: msg.h,
      v: clamp(msg.v, 0, MAX_SPEED),
      s: clamp(msg.s, 0, STAMINA_MAX),
      f: msg.f | 0,
    };
  }

  private onAct(m: Member, a: 'carry' | 'pass') {
    if (this.phase !== 'playing') return;
    const p = this.players.find((q) => q.connId === m.id);
    if (!p) return;
    if (a === 'carry') this.toggleCarry(p);
    else if (a === 'pass') this.passFlag(p);
  }

  // ---------------------------------------------------------------------------
  // Lobby

  lobbyPlayers(): LobbyPlayer[] {
    return [...this.members.values()]
      .filter((m) => m.hello)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((m) => ({ id: m.id, name: m.name, w: m.w, unit: m.unit, ready: m.ready, host: m.id === this.ownerId, waiting: m.waiting }));
  }

  broadcastLobby(): void {
    const msg: ServerMsg = {
      t: 'lobby',
      room: this.room,
      mode: this.mode,
      bots: this.botsOn,
      phase: this.phase,
      players: this.lobbyPlayers(),
      timeLeft: this.phase === 'playing' ? Math.max(0, this.duration - this.time) : 0,
    };
    for (const m of this.members.values()) if (m.hello) m.conn.send(msg);
  }

  // ---------------------------------------------------------------------------
  // Match setup

  /** Least-used character variant, so a room shows as many different ruckers as possible. */
  private pickSkin(): number {
    const used = new Array<number>(RUCKER_VARIANTS).fill(0);
    for (const q of this.players) used[q.skin % RUCKER_VARIANTS]++;
    const least = Math.min(...used);
    const options = used.flatMap((c, i) => (c === least ? [i] : []));
    return options[Math.floor(this.rng() * options.length)];
  }

  private newPlayer(fields: {
    id: string;
    sid: string;
    name: string;
    team: number;
    bot: boolean;
    unit: Unit;
    w: number;
    connId: string | null;
    slot: number;
  }): HPlayer {
    const s = this.world.startSlot(fields.slot);
    const lb = packLb(fields.unit, fields.w);
    const p: HPlayer = {
      n: this.nextN++,
      id: fields.id,
      sid: fields.sid,
      name: fields.name,
      team: fields.team,
      bot: fields.bot,
      lb,
      unit: fields.unit,
      w: fields.w,
      skin: this.pickSkin(),
      m: makeMover(s.x, s.z, s.h, this.world),
      prevX: s.x,
      prevZ: s.z,
      pending: null,
      sinceState: 0,
      connId: fields.connId,
      gone: false,
      hotspot: false,
      hotT: 0,
      blister: false,
      fixing: false,
      fixProg: 0,
      electroT: 0,
      surgeT: 0,
      frozenT: 0,
      carrying: -1,
      carriedBy: -1,
      bonked: false,
      streakT: 0,
      stillT: 0,
      streakLvl: 0,
      score: 0,
      distU: 0,
      cpNext: 1,
      cpCount: 0,
      laps: 0,
      forcedHotAt: 38 + this.rng() * 40,
      passCd: 0,
      stats: emptyStats(),
      bd: { base: 0, mult: 0, cp: 0, extra: 0, pen: 0 },
      brain: fields.bot ? makeBrain(this.rng) : null,
      hackFrom: 0,
      cadreDone: false,
    };
    return p;
  }

  startMatch(): void {
    const humans = [...this.members.values()].filter((m) => m.hello).sort((a, b) => a.joinedAt - b.joinedAt);
    if (!humans.length) return;
    for (const m of humans) {
      m.waiting = false;
      m.ready = false;
    }
    this.players = [];
    this.nextN = 0;
    this.time = 0;
    this.events = [];
    this.cadre = null;
    this.finalAnnounced = false;
    const botsOn = this.botsOn || this.solo || (this.mode === 'rivals' && humans.length < 2);
    const ownerUnit = humans[0].unit;
    let slot = 0;
    const teamOf = (i: number) => (this.mode === 'rivals' ? i % 2 : 0);
    humans.forEach((m, i) => {
      this.players.push(
        this.newPlayer({ id: m.id, sid: m.sid, name: m.name, team: teamOf(i), bot: false, unit: m.unit, w: m.w, connId: m.id, slot: slot++ }),
      );
    });
    if (botsOn) {
      const names = [...BOT_NAMES].sort(() => this.rng() - 0.5);
      const used = new Set(this.players.map((p) => p.name));
      const addBot = (team: number) => {
        let name = names.pop() || 'Rucker Bot';
        while (used.has(name) && names.length) name = names.pop()!;
        used.add(name);
        const r = this.rng();
        const w = r < 0.15 ? 0 : r < 0.55 ? 1 : r < 0.85 ? 2 : 3;
        this.players.push(
          this.newPlayer({ id: 'bot-' + this.nextN, sid: '', name, team, bot: true, unit: ownerUnit, w, connId: null, slot: slot++ }),
        );
      };
      if (this.mode === 'team') {
        const target = Math.min(MAX_PLAYERS, Math.max(4, humans.length));
        while (this.players.length < target) addBot(0);
      } else {
        const per = Math.min(4, Math.max(3, Math.ceil(humans.length / 2)));
        for (const team of [0, 1]) {
          while (this.players.filter((p) => p.team === team).length < per) addBot(team);
        }
      }
    }
    const teams = this.mode === 'rivals' ? [0, 1] : [0];
    this.flags = teams.map((team) => {
      const members = this.players.filter((p) => p.team === team);
      const carrier = members.find((p) => !p.bot) ?? members[0];
      return { team, state: 0 as const, carrier: carrier ? carrier.n : -1, x: carrier?.m.x ?? 0, z: carrier?.m.z ?? 0, fallT: 0 };
    });
    this.pickups = this.world.pickupSpots.map((s) => ({ id: s.id, k: s.k, x: s.x, z: s.z, active: s.k !== 's', respawnT: 0, name: s.name }));
    const types: CadreType[] = ['race', 'gold', 'huddle'];
    if (this.players.length < 2) types.splice(2, 1);
    types.sort(() => this.rng() - 0.5);
    const d = this.duration;
    this.cadreSchedule = [
      { at: d * 0.19, type: types[0] },
      { at: d * 0.44, type: types[1] },
      { at: d * 0.69, type: types[2] ?? types[0] },
    ];
    this.surgeSchedule = [d * 0.1, d * 0.31, d * 0.56, d * 0.8];
    this.countdown = COUNTDOWN_SECONDS;
    this.phase = 'countdown';
    for (const p of this.players) {
      if (p.connId) this.members.get(p.connId)?.conn.send(this.startMsg(p.n, this.countdown));
    }
    this.broadcastLobby();
  }

  private startMsg(you: number, cd: number): ServerMsg {
    const players: StartPlayer[] = this.players.map((p) => ({
      n: p.n,
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      lb: p.lb,
      unit: p.unit,
      w: p.w,
      x: r2(p.m.x),
      z: r2(p.m.z),
      h: r2(p.m.heading),
      skin: p.skin,
    }));
    return {
      t: 'start',
      mode: this.mode,
      dur: this.duration,
      cd,
      players,
      you,
      pk: this.pickups.map((k) => ({ id: k.id, k: k.k, x: r2(k.x), z: r2(k.z) })),
    };
  }

  // ---------------------------------------------------------------------------
  // Simulation

  tick(dt: number): void {
    if (this.phase === 'lobby' || this.phase === 'results') {
      this.lobbyBeat += dt;
      if (this.lobbyBeat > 3) {
        this.lobbyBeat = 0;
        this.broadcastLobby();
      }
      return;
    }
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      for (const p of this.players) {
        if (p.pending) {
          p.m.stamina = p.pending.s;
          p.pending = null;
        }
      }
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.time = 0;
        this.broadcastLobby();
      }
      this.sendSnapshot();
      return;
    }
    this.time += dt;
    this.stepPlayers(dt);
    this.stepFlags(dt);
    this.stepPickups(dt);
    this.stepCadre(dt);
    if (!this.finalAnnounced && this.isFinalPush) {
      this.finalAnnounced = true;
      this.events.push({ k: 'final' });
    }
    this.sendSnapshot();
    this.flushEvents();
    if (this.time >= this.duration) this.endMatch();
  }

  playerByN(n: number): HPlayer | undefined {
    return this.players[n];
  }

  flagOf(team: number): HFlag | undefined {
    return this.flags.find((f) => f.team === team);
  }

  isFlagCarrier(p: HPlayer): boolean {
    const f = this.flagOf(p.team);
    return !!f && f.state === 0 && f.carrier === p.n;
  }

  private mult(p: HPlayer): number {
    return (
      (1 + STREAK_STEP_BONUS * p.streakLvl) *
      (this.isFlagCarrier(p) ? FLAG_SCORE_MUL : 1) *
      (p.surgeT > 0 ? 2 : 1) *
      (this.isFinalPush ? 2 : 1)
    );
  }

  private award(p: HPlayer, amount: number, cat: 'cp' | 'extra'): number {
    const b = amount * this.mult(p);
    p.score += b;
    p.bd[cat] += b;
    return Math.round(b * 10) / 10;
  }

  private mods(p: HPlayer): MoverMods {
    const carried = p.carrying >= 0 ? this.players[p.carrying] : undefined;
    return {
      packLb: p.lb,
      extraLb: carried ? BUDDY_BODY_LB + carried.lb : 0,
      blister: p.blister,
      flag: this.isFlagCarrier(p),
      carrying: p.carrying >= 0,
      electro: p.electroT > 0,
      frozen: p.frozenT > 0,
      carried: p.carriedBy >= 0,
      fixing: p.fixing,
    };
  }

  private stepPlayers(dt: number) {
    const W = this.world;
    for (const p of this.players) {
      p.prevX = p.m.x;
      p.prevZ = p.m.z;
      p.passCd = Math.max(0, p.passCd - dt);
    }
    for (const p of this.players) {
      if (p.gone) continue;
      let credited = 0;
      const wasBonked = p.bonked;
      if (p.bot) {
        const think = botThink(this, p, dt);
        p.fixing = think.fixing;
        if (think.act === 'carry') this.toggleCarry(p);
        else if (think.act === 'pass') this.passFlag(p);
        const res = stepMover(p.m, this.mods(p), think.intent, dt, W);
        if (p.carriedBy < 0 && p.frozenT <= 0) credited = res.moved;
        p.bonked = p.m.bonkT > 0;
      } else {
        p.sinceState += dt;
        const st = p.pending;
        if (st) {
          p.pending = null;
          p.m.stamina = st.s;
          p.bonked = (st.f & C_BONK) !== 0;
          p.fixing = (st.f & C_FIXING) !== 0 && st.v < 1;
          p.m.sprinting = (st.f & 1) !== 0;
          if (p.carriedBy < 0) {
            const d = Math.hypot(st.x - p.m.x, st.z - p.m.z);
            // Distance credit is capped at what the fastest legal rucker could
            // cover since the last update (with slack for bunched packets).
            const allowed = MAX_SPEED * (p.sinceState + 0.1) * 1.25;
            if (W.isBlocked(st.x, st.z)) {
              // ignore impossible position
            } else {
              if (d < 30 && p.frozenT <= 0) credited = Math.min(d, allowed);
              p.m.x = st.x;
              p.m.z = st.z;
              p.m.y = W.groundAt(st.x, st.z);
            }
            p.m.heading = st.h;
            p.m.speed = st.v;
            p.m.moving = st.v > 0.6;
          }
          p.sinceState = 0;
        } else if (p.sinceState > 0.6) {
          p.m.speed = 0;
          p.m.moving = false;
        }
        const ter = W.typeAt(p.m.x, p.m.z);
        p.m.ter = ter;
        if (TERRAIN[ter].wet) p.m.wet = 1;
        else p.m.wet = Math.max(0, p.m.wet - dt / 20);
      }
      if (p.bonked && !wasBonked) {
        p.stats.bonks++;
        this.events.push({ k: 'bonk', n: p.n });
        this.resetStreak(p);
        this.dropFlagIfCarrier(p);
        if (p.carrying >= 0) this.releaseCarry(p);
      }
      // Carried ruckers ride on their buddy.
      if (p.carriedBy >= 0) {
        const c = this.players[p.carriedBy];
        if (c) {
          p.m.x = c.m.x;
          p.m.z = c.m.z;
          p.m.y = c.m.y;
          p.m.heading = c.m.heading;
          p.m.speed = c.m.speed;
        }
        credited = 0;
      }
      p.frozenT = Math.max(0, p.frozenT - dt);
      p.electroT = Math.max(0, p.electroT - dt);
      p.surgeT = Math.max(0, p.surgeT - dt);
      if (p.carrying >= 0) p.stats.carrySeconds += dt;
      if (p.m.sprinting && p.m.moving) p.stats.shuffleSeconds += dt;
      if (this.isFlagCarrier(p)) p.stats.flagSeconds += dt;

      // Distance score: weight x distance x multipliers.
      if (credited > 0) {
        const carried = p.carrying >= 0 ? this.players[p.carrying] : undefined;
        const weight = p.lb + (carried ? BUDDY_BODY_LB + carried.lb : 0);
        const base = weight * credited * MI_PER_UNIT;
        const total = base * this.mult(p);
        p.score += total;
        p.bd.base += base;
        p.bd.mult += total - base;
        p.distU += credited;
      }
      this.stepStreak(p, dt);
      this.stepCheckpoints(p);
      this.stepFeet(p, dt);
      this.stepCarry(p);
    }
  }

  private resetStreak(p: HPlayer) {
    p.streakT = 0;
    p.stillT = 0;
    p.streakLvl = 0;
  }

  private stepStreak(p: HPlayer, dt: number) {
    if (p.bonked) {
      this.resetStreak(p);
      return;
    }
    if (p.carriedBy >= 0 || p.frozenT > 0 || p.fixing) return;
    if (p.m.speed > WALK_SPEED * 0.6) {
      p.stillT = 0;
      p.streakT += dt;
      const lvl = Math.min(STREAK_MAX_LEVEL, Math.floor(p.streakT / STREAK_STEP_SECONDS));
      if (lvl > p.streakLvl) {
        p.streakLvl = lvl;
        p.stats.maxStreak = Math.max(p.stats.maxStreak, lvl);
        this.events.push({ k: 'streak', n: p.n, lvl });
      }
    } else {
      p.stillT += dt;
      if (p.stillT > STREAK_STILL_GRACE && p.streakT > 0) this.resetStreak(p);
    }
  }

  private stepCheckpoints(p: HPlayer) {
    if (p.carriedBy >= 0) return;
    const cps = this.world.checkpoints;
    const cp = cps[p.cpNext];
    if (segDist(cp.x, cp.z, p.prevX, p.prevZ, p.m.x, p.m.z) > CHECKPOINT_RADIUS) return;
    if (p.cpNext === 0) {
      p.laps++;
      const b = this.award(p, LAP_BONUS * p.lb, 'cp');
      this.events.push({ k: 'lap', n: p.n, lap: p.laps, b });
    } else {
      const b = this.award(p, CHECKPOINT_BONUS * p.lb, 'cp');
      this.events.push({ k: 'cp', n: p.n, i: p.cpNext, b });
    }
    p.stats.checkpoints++;
    p.cpNext = (p.cpNext + 1) % cps.length;
    p.cpCount++;
  }

  private stepFeet(p: HPlayer, dt: number) {
    if (p.carriedBy >= 0) {
      p.fixProg = 0;
      return;
    }
    if (!p.hotspot && !p.blister && p.frozenT <= 0) {
      const moving = p.m.speed > 1;
      const rate = 0.0042 * (p.lb / 20) * (p.m.sprinting ? 2.6 : moving ? 1 : 0) * (1 + 3 * p.m.wet);
      const forced = p.stats.hotspots === 0 && this.time > p.forcedHotAt && moving;
      if (forced || this.rng() < rate * dt) {
        p.hotspot = true;
        p.hotT = HOTSPOT_SECONDS;
        p.stats.hotspots++;
        this.events.push({ k: 'hot', n: p.n });
      }
    }
    if (p.hotspot) {
      p.hotT -= dt;
      if (p.hotT <= 0 && !(p.fixing && p.fixProg > 0)) {
        p.hotspot = false;
        p.blister = true;
        p.stats.blisters++;
        p.fixProg = 0;
        this.events.push({ k: 'blis', n: p.n });
      }
    }
    if ((p.hotspot || p.blister) && p.fixing && p.m.speed < 1) {
      p.fixProg += dt;
      const need = p.hotspot ? HOTSPOT_FIX_SECONDS : BLISTER_FIX_SECONDS;
      if (p.fixProg >= need) {
        p.fixProg = 0;
        if (p.hotspot) {
          p.hotspot = false;
          p.stats.hotspotsFixed++;
          const b = this.award(p, HOTSPOT_FIX_BONUS * p.lb, 'extra');
          this.events.push({ k: 'fix', n: p.n, b });
        } else {
          p.blister = false;
          this.events.push({ k: 'bfix', n: p.n });
        }
      }
    } else if (!p.fixing) {
      p.fixProg = 0;
    }
  }

  // Buddy carry ---------------------------------------------------------------

  private toggleCarry(p: HPlayer) {
    if (p.carrying >= 0) {
      this.releaseCarry(p);
      return;
    }
    if (p.carriedBy >= 0) {
      const c = this.players[p.carriedBy];
      if (c) this.releaseCarry(c);
      return;
    }
    if (p.bonked || p.frozenT > 0 || p.m.stamina < 10) return;
    let best: HPlayer | undefined;
    let bestD = CARRY_RADIUS * CARRY_RADIUS;
    for (const q of this.players) {
      if (q === p || q.gone || q.team !== p.team || q.carriedBy >= 0 || q.carrying >= 0) continue;
      if (!(q.bonked || q.m.stamina < CARRY_LOW_STAMINA || q.bot)) continue;
      const d = dist2(p.m.x, p.m.z, q.m.x, q.m.z);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (!best) return;
    p.carrying = best.n;
    best.carriedBy = p.n;
    best.fixing = false;
    p.stats.carries++;
    this.events.push({ k: 'carry', a: p.n, b: best.n });
  }

  releaseCarry(p: HPlayer) {
    if (p.carrying < 0) return;
    const q = this.players[p.carrying];
    p.carrying = -1;
    if (!q) return;
    q.carriedBy = -1;
    const side = Math.atan2(p.m.vx, p.m.vz) + Math.PI / 2;
    let x = p.m.x + Math.sin(side) * 1.4;
    let z = p.m.z + Math.cos(side) * 1.4;
    if (this.world.isBlocked(x, z)) {
      x = p.m.x;
      z = p.m.z;
    }
    q.m.x = x;
    q.m.z = z;
    q.m.vx = 0;
    q.m.vz = 0;
    q.prevX = x;
    q.prevZ = z;
    q.pending = null;
    this.events.push({ k: 'drop', a: p.n, b: q.n, x: r2(x), z: r2(z) });
  }

  private stepCarry(p: HPlayer) {
    if (p.carrying < 0) return;
    const q = this.players[p.carrying];
    if (!q || q.gone || p.gone || p.bonked || p.frozenT > 0) {
      this.releaseCarry(p);
      return;
    }
    if (q.m.stamina >= 96) this.releaseCarry(p);
  }

  // Flags ---------------------------------------------------------------------

  private dropFlagIfCarrier(p: HPlayer) {
    const f = this.flagOf(p.team);
    if (!f || f.state !== 0 || f.carrier !== p.n) return;
    f.state = 1;
    f.fallT = FLAG_FALL_SECONDS;
    f.x = p.m.x;
    f.z = p.m.z;
    this.events.push({ k: 'ffall', team: f.team, n: p.n });
  }

  private canHoldFlag(q: HPlayer): boolean {
    return !q.gone && !q.bonked && q.carriedBy < 0 && q.frozenT <= 0;
  }

  passFlag(p: HPlayer) {
    const f = this.flagOf(p.team);
    if (!f || f.state !== 0 || f.carrier !== p.n || p.passCd > 0) return;
    let best: HPlayer | undefined;
    let bestD = FLAG_PASS_RADIUS * FLAG_PASS_RADIUS;
    for (const q of this.players) {
      if (q === p || q.team !== p.team || !this.canHoldFlag(q)) continue;
      const d = dist2(p.m.x, p.m.z, q.m.x, q.m.z);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (!best) return;
    f.carrier = best.n;
    best.passCd = 1.5;
    this.events.push({ k: 'fpass', team: f.team, from: p.n, to: best.n });
  }

  private stepFlags(dt: number) {
    for (const f of this.flags) {
      if (f.state === 0) {
        const c = this.players[f.carrier];
        if (!c || c.gone) {
          f.state = 1;
          f.fallT = FLAG_FALL_SECONDS;
          this.events.push({ k: 'ffall', team: f.team, n: f.carrier });
        } else {
          f.x = c.m.x;
          f.z = c.m.z;
        }
        continue;
      }
      if (f.state === 1) {
        f.fallT -= dt;
        let best: HPlayer | undefined;
        let bestD = FLAG_CATCH_RADIUS * FLAG_CATCH_RADIUS;
        for (const q of this.players) {
          if (q.team !== f.team || !this.canHoldFlag(q) || q.n === f.carrier) continue;
          const d = dist2(f.x, f.z, q.m.x, q.m.z);
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        }
        if (best) {
          f.state = 0;
          f.carrier = best.n;
          best.stats.flagSaves++;
          const b = this.award(best, FLAG_SAVE_BONUS * best.lb, 'extra');
          this.events.push({ k: 'fsave', team: f.team, n: best.n, b });
          continue;
        }
        if (f.fallT <= 0) {
          f.state = 2;
          f.fallT = 0;
          let pen = 0;
          for (const q of this.players) {
            if (q.team !== f.team || q.gone) continue;
            const p = Math.min(q.score, FLAG_DOWN_PENALTY * q.lb);
            pen = Math.max(pen, p);
            q.score -= p;
            q.bd.pen += p;
            q.frozenT = BURPEE_SECONDS;
            if (q.carrying >= 0) this.releaseCarry(q);
            this.events.push({ k: 'freeze', n: q.n, d: BURPEE_SECONDS });
          }
          this.events.push({ k: 'fdown', team: f.team, p: Math.round(pen) });
        }
        continue;
      }
      // Down: whoever on the team is nearest picks it up after the burpees.
      let best: HPlayer | undefined;
      let bestD = Infinity;
      for (const q of this.players) {
        if (q.team !== f.team || q.gone || q.carriedBy >= 0) continue;
        const d = dist2(f.x, f.z, q.m.x, q.m.z) + (q.bonked ? 1e6 : 0);
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
      if (best && best.frozenT <= 0.05) {
        f.state = 0;
        f.carrier = best.n;
        this.events.push({ k: 'fpass', team: f.team, from: -1, to: best.n });
      }
    }
  }

  // Pickups -------------------------------------------------------------------

  private stepPickups(dt: number) {
    for (const k of this.pickups) {
      if (!k.active) {
        if (k.respawnT > 0) {
          k.respawnT -= dt;
          if (k.respawnT <= 0) k.active = true;
        }
        continue;
      }
      if (k.k === 's' && k.respawnT < 0) {
        k.respawnT += dt;
        if (k.respawnT >= 0) {
          k.active = false;
          k.respawnT = 0;
          continue;
        }
      }
      for (const p of this.players) {
        if (p.gone || p.carriedBy >= 0) continue;
        if (segDist(k.x, k.z, p.prevX, p.prevZ, p.m.x, p.m.z) > PICKUP_RADIUS) continue;
        this.collect(p, k);
        break;
      }
    }
    for (const at of this.surgeSchedule) {
      if (this.time - dt < at && this.time >= at) this.spawnSurge();
    }
  }

  private collect(p: HPlayer, k: HPickup) {
    k.active = false;
    if (k.k === 'w') {
      k.respawnT = WATER_RESPAWN;
      p.stats.water++;
      this.giveStamina(p, WATER_STAMINA);
    } else if (k.k === 'e') {
      k.respawnT = ELECTRO_RESPAWN;
      p.stats.electro++;
      p.electroT = ELECTRO_SECONDS;
      this.giveStamina(p, ELECTRO_STAMINA);
    } else {
      k.respawnT = 0;
      p.stats.surges++;
      p.surgeT = SURGE_SECONDS;
    }
    this.events.push({ k: 'pk', n: p.n, id: k.id, kind: k.k });
  }

  private giveStamina(p: HPlayer, d: number) {
    if (p.bot) p.m.stamina = Math.min(STAMINA_MAX, p.m.stamina + d);
    else {
      p.m.stamina = Math.min(STAMINA_MAX, p.m.stamina + d);
      this.events.push({ k: 'stam', n: p.n, d });
    }
  }

  private spawnSurge(): void {
    const idle = this.pickups.filter((k) => k.k === 's' && !k.active);
    if (!idle.length) return;
    const k = idle[Math.floor(this.rng() * idle.length)];
    k.active = true;
    k.respawnT = -22; // negative: time until it fades
    this.events.push({ k: 'surge', id: k.id, name: k.name || 'the course' });
  }

  // Cadre orders --------------------------------------------------------------

  private stepCadre(_dt: number) {
    for (const c of this.cadreSchedule) {
      if (this.time - _dt < c.at && this.time >= c.at) this.beginCadre(c.type);
    }
    const run = this.cadre;
    if (!run || run.resolved) return;
    if (run.type === 'race') {
      // time hack: a trail mile inside the window, which takes a shuffle burst
      for (const q of this.players) {
        if (q.gone || q.cadreDone || q.distU - q.hackFrom < HACK_UNITS) continue;
        q.cadreDone = true;
        q.stats.cadreWins++;
        const b = this.award(q, CADRE_BONUS * q.lb, 'extra');
        this.events.push({ k: 'cwin', n: q.n, b });
      }
    }
    if (run.type === 'huddle') {
      for (const f of this.flags) {
        if (f.state !== 0) continue;
        const team = this.players.filter((q) => q.team === f.team && !q.gone);
        const together = team.every((q) => dist2(q.m.x, q.m.z, f.x, f.z) < 15 * 15);
        if (together) {
          const t = (run.huddle.get(f.team) ?? 0) + _dt;
          run.huddle.set(f.team, t);
          if (t >= 5) {
            run.huddle.set(f.team, -999);
            for (const q of team) {
              q.stats.cadreWins++;
              const b = this.award(q, CADRE_BONUS * q.lb, 'extra');
              this.events.push({ k: 'cwin', n: q.n, b });
            }
          }
        }
      }
    }
    if (this.time >= run.state.ends) run.resolved = true;
  }

  private beginCadre(type: CadreType) {
    const dur = type === 'race' ? HACK_SECONDS : type === 'gold' ? 22 : 25;
    const state: CadreState = { type, text: CADRE_TEXT[type], ends: this.time + dur, dur };
    this.cadre = { state, type, start: this.time, huddle: new Map(), resolved: false };
    if (type === 'race') {
      for (const p of this.players) {
        p.hackFrom = p.distU;
        p.cadreDone = false;
      }
    } else if (type === 'gold') {
      for (const k of this.pickups) {
        if (k.k === 's' && !k.active) {
          k.active = true;
          k.respawnT = -22;
        }
      }
    }
    this.events.push({ k: 'cadre', c: state });
  }

  // Networking out ------------------------------------------------------------

  private flagsOf(p: HPlayer): number {
    let f = 0;
    if (p.m.sprinting && p.m.moving) f |= F_SPRINT;
    if (p.bonked) f |= F_BONK;
    if (p.carrying >= 0) f |= F_CARRYING;
    if (p.carriedBy >= 0) f |= F_CARRIED;
    if (this.isFlagCarrier(p)) f |= F_FLAG;
    if (p.hotspot) f |= F_HOTSPOT;
    if (p.blister) f |= F_BLISTER;
    if (p.fixing) f |= F_FIXING;
    if (p.frozenT > 0) f |= F_FROZEN;
    if (p.surgeT > 0) f |= F_SURGE;
    if (p.electroT > 0) f |= F_ELECTRO;
    if (p.m.wet > 0.05) f |= F_WET;
    if (p.m.moving) f |= F_MOVING;
    if (p.gone) f |= F_GONE;
    return f;
  }

  private sendSnapshot() {
    const ps: SnapPlayer[] = this.players.map((p) => [
      p.n,
      r2(p.m.x),
      r2(p.m.z),
      r2(p.m.heading),
      r1(p.m.speed),
      this.flagsOf(p),
      Math.round(p.m.stamina),
      r1(p.score),
      p.cpNext,
      p.carrying >= 0 ? p.carrying : p.carriedBy,
      p.streakLvl,
      r1(Math.max(0, p.hotT)),
      r2(p.hotspot ? p.fixProg / HOTSPOT_FIX_SECONDS : p.blister ? p.fixProg / BLISTER_FIX_SECONDS : 0),
      p.laps,
    ]);
    const fl: SnapFlag[] = this.flags.map((f) => [f.team, f.state, f.carrier, r2(f.x), r2(f.z), r2(f.fallT)]);
    const pk = this.pickups.map((k) => (k.active ? '1' : '0')).join('');
    const cadre = this.cadre && !this.cadre.resolved ? this.cadre.state : null;
    const msg: ServerMsg = { t: 'snap', tm: r2(this.phase === 'countdown' ? -this.countdown : this.time), ps, fl, pk, cadre };
    this.toMatch(msg);
  }

  private flushEvents() {
    if (!this.events.length) return;
    const msg: ServerMsg = { t: 'ev', e: this.events };
    this.events = [];
    this.toMatch(msg);
  }

  private toMatch(msg: ServerMsg) {
    for (const p of this.players) {
      if (!p.connId) continue;
      const m = this.members.get(p.connId);
      if (m) m.conn.send(msg);
    }
  }

  private endMatch() {
    this.flushEvents();
    const sorted = [...this.players].sort((a, b) => b.score - a.score);
    const rows: ResultRow[] = sorted.map((p, i) => ({
      n: p.n,
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      lb: p.lb,
      unit: p.unit,
      w: p.w,
      score: Math.round(p.score * 10) / 10,
      distU: Math.round(p.distU * 10) / 10,
      laps: p.laps,
      place: i + 1,
      stats: { ...p.stats, flagSeconds: Math.round(p.stats.flagSeconds), carrySeconds: Math.round(p.stats.carrySeconds), shuffleSeconds: Math.round(p.stats.shuffleSeconds) },
      bd: {
        base: Math.round(p.bd.base * 10) / 10,
        mult: Math.round(p.bd.mult * 10) / 10,
        cp: Math.round(p.bd.cp * 10) / 10,
        extra: Math.round(p.bd.extra * 10) / 10,
        pen: Math.round(p.bd.pen * 10) / 10,
      },
    }));
    const teamIds = this.mode === 'rivals' ? [0, 1] : [0];
    const teams = teamIds.map((team) => {
      const ms = this.players.filter((p) => p.team === team);
      return { team, score: Math.round(ms.reduce((s, p) => s + p.score, 0) * 10) / 10, members: ms.length };
    });
    let winner = -1;
    if (this.mode === 'rivals' && teams.length === 2 && teams[0].score !== teams[1].score) {
      winner = teams[0].score > teams[1].score ? 0 : 1;
    }
    this.phase = 'results';
    this.cadre = null;
    this.toMatch({ t: 'end', mode: this.mode, rows, teams, winner, dur: this.duration });
    for (const m of this.members.values()) m.waiting = false;
    this.broadcastLobby();
  }
}
