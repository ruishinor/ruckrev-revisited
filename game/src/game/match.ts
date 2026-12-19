// Client-side match: local movement (client-authoritative), interpolation of
// everyone else, and all the feedback (sound, popups, banners, camera).
import * as THREE from 'three';
import { cheerFrom, effortFrom, fatigueFrom, heartFrom, smoothEffort } from '../audio/library';
import { audioScene } from '../audio/scene';
import { haptic, sfx } from '../audio/sfx';
import type { Net } from '../net/net';
import {
  BUDDY_BODY_LB,
  CARRY_LOW_STAMINA,
  CARRY_RADIUS,
  FLAG_FALL_SECONDS,
  FLAG_PASS_RADIUS,
  FLAG_SCORE_MUL,
  HACK_MILES,
  HOST_TICK_HZ,
  KM_PER_MI,
  MI_PER_UNIT,
  SHUFFLE_FORM_SECONDS,
  STREAK_STEP_BONUS,
  TEAM_COLORS,
  TEAM_NAMES,
  type Unit,
} from '../shared/constants';
import { distIn, fmtInt, fmtPace, packLabel, paceUnit, scoreIn, scoreUnit } from '../shared/format';
import { angleDelta, dist2 } from '../shared/math';
import { MAX_SPEED, type Mover, makeMover, stepMover } from '../shared/physics';
import {
  C_BONK,
  C_FIXING,
  C_MOVING,
  C_SPRINT,
  type CadreState,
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
  F_SPRINT,
  F_SURGE,
  F_WET,
  type GameEvent,
  type Mode,
  type SnapFlag,
  type SnapPlayer,
  type StartPlayer,
} from '../shared/protocol';
import { Ter, type World } from '../shared/world';
import { FlagView, PickupBatch, PickupView } from '../render/props';
import { preloadRuckers } from '../render/assets';
import { type Pose, RuckerView } from '../render/rucker';
import type { GameRenderer } from '../render/scene';
import type { Controls } from '../ui/controls';
import { esc, type Hud, type MapDot } from '../ui/hud';
import { ICON } from '../ui/icons';

const INTERP_DELAY = 0.11;

interface Sample {
  t: number;
  x: number;
  z: number;
  h: number;
  v: number;
}

interface PState {
  info: StartPlayer;
  view: RuckerView;
  samples: Sample[];
  flags: number;
  stamina: number;
  score: number;
  cpNext: number;
  partner: number;
  streak: number;
  hotT: number;
  fixProg: number;
  laps: number;
  rx: number;
  rz: number;
  ry: number;
  rh: number;
  rv: number;
}

export interface MatchOptions {
  world: World;
  renderer: GameRenderer;
  hud: Hud;
  controls: Controls;
  net: Net;
  unit: Unit;
  start: {
    mode: Mode;
    dur: number;
    cd: number;
    players: StartPlayer[];
    you: number;
    pk: { id: number; k: 'w' | 'e' | 's'; x: number; z: number }[];
  };
  tipsSeen: Set<string>;
  onTipSeen: (k: string) => void;
  touch: boolean;
}

const LOCAL_TIPS: Record<string, string> = {
  start: '<b>Ruck the loop.</b> Every step scores <b>pack weight × distance</b>. A steady march is sustainable; the ruck shuffle is for short bursts.',
  hot: '<b>HOTSPOT!</b> Stop and hold <b>TAPE</b> (F) for 1 second, or it turns into a blister. Real rule: deal with hotspots early.',
  low: '<b>Stamina low.</b> Walk, stand still for a moment, or grab water <b>💧</b>. At zero you <b>bonk</b> and lose your streak.',
  flag: '<b>You carry the team flag: ×1.3 points.</b> It must never touch the ground. Pass it (Q) to a teammate before you run dry.',
  wet: '<b>Wet feet blister faster.</b> On a real ruck, change socks after water crossings and tape hotspots early.',
  sand: '<b>Sand and mud are slow and costly.</b> The firm ground beside the trail is sometimes the smarter line.',
  carry: '<b>A teammate is struggling.</b> Get close and press <b>CARRY</b> (E). Their body weight counts for <b>your</b> score.',
  hill: '<b>Heartbreak Hill.</b> Shorten your stride and keep a steady pace. Shuffling uphill drains you fast.',
  shuffle: '<b>Ruck shuffle.</b> Short, quick steps, feet low, a slight forward lean. Use it in bursts: running under load pounds your knees and ankles.',
  form: '<b>Form breaking.</b> A long shuffle costs more with every step. March a few seconds, then go again.',
};

export class Match {
  readonly world: World;
  private r: GameRenderer;
  private hud: Hud;
  private controls: Controls;
  private net: Net;
  readonly unit: Unit;
  readonly mode: Mode;
  readonly duration: number;
  readonly me: number;
  private players = new Map<number, PState>();
  private mover: Mover;
  private myFlags = 0;
  private flags: { view: FlagView; data: SnapFlag | null; parent: number }[] = [];
  private pickups = new Map<number, PickupView>();
  private pickupBatch: PickupBatch | null = null;
  private pkActive = '';
  private time = 0;
  private snapTm = 0;
  private snapAt = 0;
  private cdEnd: number;
  private lastCount = -1;
  private started = false;
  private sendAcc = 0;
  private frozenT = 0;
  private myDist = 0;
  private lastPlace = 0;
  private overtakeAt = -99;
  private leadAt = -99;
  private cadreState: CadreState | null = null;
  private cadreDoneLocal = false;
  /** myDist when the current time hack began. */
  private hackFrom = 0;
  private finalPush = false;
  private stepAcc = 0;
  private fxAcc = 0;
  private mapAcc = 0;
  private flagFalling = false;
  private bonkShown = false;
  private disposed = false;
  private clock = 0;
  private tipsSeen: Set<string>;
  private onTipSeen: (k: string) => void;
  private touch: boolean;
  ended = false;
  private tmpV = new THREE.Vector3();
  private lastTer: Ter = Ter.TRAIL;
  /** pack plus any buddy being carried, for footsteps */
  private loadLb = 0;
  /** 0..1 of a flat-out sprint */
  private speed01 = 0;
  /** smoothed effort for breathing: rises fast, recovers slowly */
  private effortS = 0;
  private burpeeT = 0;

  constructor(o: MatchOptions) {
    this.world = o.world;
    this.r = o.renderer;
    this.hud = o.hud;
    this.controls = o.controls;
    this.net = o.net;
    this.unit = o.unit;
    this.mode = o.start.mode;
    this.duration = o.start.dur;
    this.me = o.start.you;
    this.tipsSeen = o.tipsSeen;
    this.onTipSeen = o.onTipSeen;
    this.touch = o.touch;
    this.cdEnd = performance.now() / 1000 + o.start.cd;
    const meInfo = o.start.players.find((p) => p.n === this.me)!;
    this.mover = makeMover(meInfo.x, meInfo.z, meInfo.h, this.world);
    // the local player's model first, then everyone else's
    preloadRuckers([meInfo.skin, ...o.start.players.filter((p) => p.n !== this.me).map((p) => p.skin)]);
    for (const p of o.start.players) {
      const isMe = p.n === this.me;
      const tagSub = `${packLabel(p.unit, p.w)}${p.bot ? ' · BOT' : ''}`;
      const view = new RuckerView(p.name, p.team, p.skin, p.lb, !isMe, tagSub, this.r.decals);
      view.root.position.set(p.x, this.world.groundAt(p.x, p.z), p.z);
      view.root.rotation.order = 'YXZ';
      view.root.rotation.y = p.h;
      this.r.dynamic.add(view.root);
      if (isMe) view.onStep = () => this.footStep();
      this.players.set(p.n, {
        info: p,
        view,
        samples: [{ t: 0, x: p.x, z: p.z, h: p.h, v: 0 }],
        flags: 0,
        stamina: 100,
        score: 0,
        cpNext: 1,
        partner: -1,
        streak: 0,
        hotT: 0,
        fixProg: 0,
        laps: 0,
        rx: p.x,
        rz: p.z,
        ry: this.world.groundAt(p.x, p.z),
        rh: p.h,
        rv: 0,
      });
    }
    const teams = this.mode === 'rivals' ? [0, 1] : [0];
    for (const t of teams) {
      const view = new FlagView(t);
      this.r.dynamic.add(view.group);
      this.flags.push({ view, data: null, parent: -2 });
    }
    this.pickupBatch = new PickupBatch(o.start.pk.length);
    this.r.dynamic.add(this.pickupBatch.group);
    for (const k of o.start.pk) {
      const v = new PickupView(k, this.world, this.pickupBatch);
      v.setActive(k.k !== 's');
      this.pickups.set(k.id, v);
      this.r.dynamic.add(v.group);
    }
    this.r.snapBehind(meInfo.h);
    this.hud.reset(this.unit, this.touch);
    this.hud.show(true);
    this.controls.setEnabled(true);
    this.controls.onCarry = () => this.act('carry');
    this.controls.onPass = () => this.act('pass');
    this.controls.onCamera = (dx, dy) => this.r.rotateManual(dx, dy);
    this.controls.onRunLock = (on) => {
      if (on) {
        this.r.snapBehindSoft(this.mover.heading);
        this.hud.feed('MARCH LOCK ON: steer by dragging the view', '#ffd24a');
      }
    };
    sfx.startMusic();
    sfx.setIntensity(0.1);
  }

  private pausedAt = 0;
  paused = false;

  /** Solo pause: freeze the local clock (the host simulation is paused separately). */
  setPaused(on: boolean) {
    if (on === this.paused) return;
    this.paused = on;
    const now = performance.now() / 1000;
    if (on) this.pausedAt = now;
    else {
      const d = now - this.pausedAt;
      this.cdEnd += d;
      this.snapAt += d;
    }
  }

  get myTeam(): number {
    return this.players.get(this.me)!.info.team;
  }

  private act(a: 'carry' | 'pass') {
    if (!this.started || this.ended) return;
    this.net.send({ t: 'act', a });
  }

  private showTip(key: string) {
    if (this.tipsSeen.has(key)) return;
    this.tipsSeen.add(key);
    this.onTipSeen(key);
    this.hud.tip(LOCAL_TIPS[key], key === 'start' ? 7 : 6);
  }

  // -------------------------------------------------------------------------
  // Network input

  onSnapshot(tm: number, ps: SnapPlayer[], fl: SnapFlag[], pk: string, cadre: CadreState | null) {
    const now = performance.now() / 1000;
    this.snapTm = tm;
    this.snapAt = now;
    for (const s of ps) {
      const p = this.players.get(s[0]);
      if (!p) continue;
      p.flags = s[5];
      p.stamina = s[6];
      p.score = s[7];
      p.cpNext = s[8];
      p.partner = s[9];
      p.streak = s[10];
      p.hotT = s[11];
      p.fixProg = s[12];
      p.laps = s[13];
      if (s[0] !== this.me) {
        p.samples.push({ t: now, x: s[1], z: s[2], h: s[3], v: s[4] });
        if (p.samples.length > 12) p.samples.shift();
      }
    }
    const mine = this.players.get(this.me)!;
    this.myFlags = mine.flags;
    fl.forEach((f, i) => {
      if (this.flags[i]) this.flags[i].data = f;
    });
    if (pk !== this.pkActive) {
      this.pkActive = pk;
      for (const [id, v] of this.pickups) v.setActive(pk[id] === '1');
    }
    this.cadreState = cadre;
    if (!cadre) this.cadreDoneLocal = false;
  }

  onEvents(evs: GameEvent[]) {
    for (const e of evs) this.handleEvent(e);
  }

  private nameOf(n: number): string {
    return this.players.get(n)?.info.name ?? 'Someone';
  }

  private screenOfMe(): { x: number; y: number } {
    const p = this.players.get(this.me)!;
    this.tmpV.set(p.rx, p.ry + 2.4, p.rz).project(this.r.camera);
    return { x: (this.tmpV.x * 0.5 + 0.5) * window.innerWidth, y: (-this.tmpV.y * 0.5 + 0.5) * window.innerHeight };
  }

  private pop(text: string, color: string) {
    const s = this.screenOfMe();
    this.hud.popup(text, color, s.x - 40 + (Math.random() - 0.5) * 40, s.y - 10);
  }

  private fmtB(b: number) {
    return `+${fmtInt(scoreIn(this.unit, b))}`;
  }

  private handleEvent(e: GameEvent) {
    const me = this.me;
    const myTeam = this.myTeam;
    const hud = this.hud;
    switch (e.k) {
      case 'cp': {
        if (e.n !== me) break;
        const cp = this.world.checkpoints[e.i];
        sfx.checkpoint();
        haptic(25);
        hud.banner(`CHECKPOINT ${e.i}`, `${cp?.name ?? ''} · ${this.fmtB(e.b)} ${scoreUnit(this.unit)}`, '#ffd24a');
        this.pop(this.fmtB(e.b), '#ffd24a');
        hud.bump();
        if (cp) this.r.fx.burst(cp.x, this.mover.y + 2, cp.z, '#ffd24a', 30);
        break;
      }
      case 'lap': {
        if (e.n === me) {
          sfx.lap();
          haptic([30, 50, 30, 50, 60]);
          hud.banner(`LAP ${e.lap}!`, `${this.fmtB(e.b)} ${scoreUnit(this.unit)} · KEEP MOVING`, '#ffd24a');
          hud.flash();
          this.r.fx.confetti(this.mover.x, this.mover.y, this.mover.z, 80);
          this.r.shake(0.5);
          this.pop(this.fmtB(e.b), '#ffd24a');
        } else hud.feed(`${this.nameOf(e.n)} finished lap ${e.lap}`);
        break;
      }
      case 'pk': {
        const v = this.pickups.get(e.id);
        if (v) {
          v.setActive(false);
          const color = e.kind === 'w' ? '#3fb6ff' : e.kind === 'e' ? '#ff9b1f' : '#ffd24a';
          this.r.fx.burst(v.info.x, this.world.heightAt(v.info.x, v.info.z) + 1.1, v.info.z, color, e.n === me ? 34 : 14);
        }
        if (e.kind !== 's') this.players.get(e.n)?.view.drink();
        if (e.n !== me) {
          if (e.kind === 's') hud.feed(`${this.nameOf(e.n)} grabbed a golden plate!`, '#ffd24a');
          break;
        }
        const streak = this.players.get(me)!.streak;
        sfx.pickup(e.kind, streak);
        haptic(15);
        if (e.kind === 'w') this.pop('+WATER', '#7fd3ff');
        else if (e.kind === 'e') {
          this.pop('ELECTROLYTES!', '#ffb35a');
          hud.feed('Electrolytes: half stamina drain for 14s', '#ffb35a');
        } else {
          hud.banner('GOLD SURGE ×2', '10 seconds of double points', '#ffd24a');
          hud.flash();
          this.r.shake(0.3);
        }
        break;
      }
      case 'stam':
        if (e.n === me) this.mover.stamina = Math.min(100, this.mover.stamina + e.d);
        break;
      case 'hot':
        if (e.n !== me) break;
        sfx.hotspot();
        haptic([40, 60, 40]);
        hud.banner('HOTSPOT!', 'Stop and tape your feet', '#ff8a7a');
        this.showTip('hot');
        break;
      case 'fix':
        if (e.n !== me) break;
        sfx.fixed();
        this.pop(`${this.fmtB(e.b)} SMART FEET`, '#8ff0a8');
        hud.feed('Hotspot taped before it became a blister. Pro move.', '#8ff0a8');
        break;
      case 'blis':
        if (e.n !== me) break;
        sfx.blister();
        haptic([80, 40, 80]);
        hud.banner('BLISTER!', '−25% speed until you tape it', '#ff6b5e');
        this.r.shake(0.25);
        break;
      case 'bfix':
        if (e.n === me) {
          sfx.fixed();
          hud.feed('Blister taped. Back to full speed.', '#8ff0a8');
        }
        break;
      case 'streak':
        if (e.n !== me) break;
        sfx.streak(e.lvl);
        this.pop(`STREAK ×${(1 + STREAK_STEP_BONUS * e.lvl).toFixed(2).replace(/0$/, '')}`, '#ff9e8f');
        if (e.lvl === 3) hud.banner('ON FIRE', 'Unbroken pace pays', '#ff9e8f');
        if (e.lvl === 6) hud.banner('MAX STREAK', '×1.9 on every step', '#ffd24a');
        break;
      case 'bonk':
        if (e.n !== me) {
          const p = this.players.get(e.n);
          if (p && p.info.team === myTeam) {
            hud.feed(`${p.info.name} bonked! Carry them (E)`, '#ff8a7a');
            const d = dist2(p.rx, p.rz, this.mover.x, this.mover.z);
            if (d < 30 * 30) this.showTip('carry');
          }
        }
        break;
      case 'ffall':
        if (e.team === myTeam) {
          this.flagFalling = true;
          sfx.flagFall();
          haptic([60, 40, 60, 40, 60]);
          hud.alert('FLAG FALLING! CATCH IT!');
          this.r.shake(0.35);
        } else hud.feed(`${TEAM_NAMES[e.team]} dropped their flag!`, TEAM_COLORS[e.team]);
        break;
      case 'fsave':
        if (e.team === myTeam) {
          this.flagFalling = false;
          hud.alert(null);
          sfx.flagSave();
          if (e.n === me) {
            haptic([30, 30, 90]);
            hud.banner('FLAG SAVED!', `Diving catch · ${this.fmtB(e.b)} ${scoreUnit(this.unit)}`, '#ffd24a');
            hud.flash();
            this.r.fx.confetti(this.mover.x, this.mover.y, this.mover.z, 50);
            this.pop(this.fmtB(e.b), '#ffd24a');
          } else hud.banner('FLAG SAVED!', `${this.nameOf(e.n)} caught it`, '#ffd24a');
        }
        break;
      case 'fdown':
        if (e.team === myTeam) {
          this.flagFalling = false;
          hud.alert(null);
          sfx.flagDown();
          haptic([200, 80, 200]);
          hud.banner('FLAG DOWN!', `It touched the ground. Burpees, everyone! −${fmtInt(scoreIn(this.unit, e.p))}`, '#ff6b5e');
          this.r.shake(0.6, 0.6);
        } else hud.feed(`${TEAM_NAMES[e.team]}'s flag hit the ground. Burpees!`, TEAM_COLORS[e.team]);
        break;
      case 'fpass':
        if (e.to === me) {
          sfx.flagPass();
          hud.banner('YOU HAVE THE FLAG', `×${FLAG_SCORE_MUL} points · Never let it touch the ground`, '#ff6b5e');
          this.showTip('flag');
        } else if (e.from === me) hud.feed(`Flag passed to ${this.nameOf(e.to)}`);
        else if (this.players.get(e.to)?.info.team === myTeam) hud.feed(`${this.nameOf(e.to)} has the flag`);
        break;
      case 'carry':
        if (e.a === me) {
          sfx.carry();
          haptic(40);
          const b = this.players.get(e.b);
          const extra = BUDDY_BODY_LB + (b?.info.lb ?? 0);
          hud.banner('BUDDY CARRY!', `+${this.unit === 'kg' ? Math.round(extra * 0.4536) + ' kg' : Math.round(extra) + ' lb'} on your back · huge points, huge drain`, '#9fe8ff');
        } else if (e.b === me) {
          sfx.carry();
          hud.banner('BUDDY CARRY', `${this.nameOf(e.a)} has you. Recovering… (E to hop off)`, '#9fe8ff');
        } else if (this.players.get(e.a)?.info.team === myTeam) hud.feed(`${this.nameOf(e.a)} is carrying ${this.nameOf(e.b)}!`, '#9fe8ff');
        break;
      case 'drop':
        if (e.b === me) {
          this.mover.x = e.x;
          this.mover.z = e.z;
          this.mover.vx = this.mover.vz = 0;
          hud.feed('Back on your feet!');
        }
        break;
      case 'freeze':
        if (e.n === me) this.frozenT = e.d;
        break;
      case 'cadre':
        this.cadreState = e.c;
        this.cadreDoneLocal = false;
        this.hackFrom = this.myDist;
        sfx.cadre();
        haptic([30, 30, 30]);
        hud.banner(e.c.type === 'gold' ? 'GOLD RUSH!' : e.c.type === 'huddle' ? 'TEAM HUDDLE!' : 'TIME HACK!', '', '#ffd24a');
        break;
      case 'cwin':
        if (e.n === me) {
          this.cadreDoneLocal = true;
          sfx.cadreDone();
          hud.banner('ORDER COMPLETE', `${this.fmtB(e.b)} ${scoreUnit(this.unit)}`, '#8ff0a8');
          this.pop(this.fmtB(e.b), '#8ff0a8');
        }
        break;
      case 'final':
        this.finalPush = true;
        sfx.finalPush();
        sfx.setIntensity(1);
        haptic([50, 50, 50, 50, 120]);
        hud.banner('FINAL PUSH!', 'Everything scores ×2. Empty the tank.', '#ffd24a');
        hud.flash();
        this.r.shake(0.4);
        break;
      case 'surge':
        hud.feed(`Golden plate spawned at ${e.name}!`, '#ffd24a');
        break;
      case 'left':
        hud.feed(`${this.nameOf(e.n)} left the match`);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Frame update

  update(dt: number) {
    if (this.disposed) return;
    this.clock += dt;
    const now = performance.now() / 1000;
    const W = this.world;
    const me = this.players.get(this.me)!;
    // countdown
    const cdLeft = this.cdEnd - now;
    if (!this.started) {
      const n = Math.ceil(cdLeft);
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) {
          sfx.countdown(n);
          this.hud.countdown(String(n), n === 3 ? `Pack: <b>${packLabel(me.info.unit, me.info.w)}</b>. Heavier = more ${scoreUnit(this.unit)} per mile, faster drain.` : '');
        }
      }
      if (cdLeft <= 0) {
        this.started = true;
        sfx.countdown(0);
        haptic(60);
        this.hud.countdown('RUCK!');
        window.setTimeout(() => this.hud.countdown(null), 700);
        this.showTip('start');
        sfx.setIntensity(0.3);
      }
    }
    // match clock from the host
    if (this.snapAt > 0) this.time = this.snapTm + (this.started ? now - this.snapAt : 0);
    const left = Math.max(0, this.duration - Math.max(0, this.time));
    this.hud.setTime(this.started ? left : this.duration, this.finalPush);
    if (this.started && !this.finalPush) sfx.setIntensity(0.3 + 0.5 * Math.min(1, this.time / this.duration));
    if (this.started && this.time > 35) this.hud.fadeKeys();

    // --- local player physics
    this.controls.update();
    const flags = this.myFlags;
    const carried = (flags & F_CARRIED) !== 0;
    const carrying = (flags & F_CARRYING) !== 0;
    const hasFlag = (flags & F_FLAG) !== 0;
    const hotspot = (flags & F_HOTSPOT) !== 0;
    const blister = (flags & F_BLISTER) !== 0;
    this.frozenT = Math.max(0, this.frozenT - dt);
    const frozen = this.frozenT > 0 || (flags & F_FROZEN) !== 0;
    const wantsFix = this.controls.fixHeld && (hotspot || blister);
    const fixing = wantsFix && this.mover.speed < 1.2;
    const yaw = this.r.camYaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);
    let ix = fx * this.controls.moveY + rx * this.controls.moveX;
    let iz = fz * this.controls.moveY + rz * this.controls.moveX;
    if (!this.started || this.ended || wantsFix) {
      ix = 0;
      iz = 0;
    }
    const partner = me.partner >= 0 ? this.players.get(me.partner) : undefined;
    const carriedLb = carrying && partner ? BUDDY_BODY_LB + partner.info.lb : 0;
    const wasBonk = this.mover.bonkT > 0;
    const mods = {
      packLb: me.info.lb,
      extraLb: carriedLb,
      blister,
      flag: hasFlag,
      carrying,
      electro: (flags & F_ELECTRO) !== 0,
      frozen: frozen || !this.started,
      carried,
      fixing,
    };
    const intent = { x: ix, z: iz, sprint: this.controls.sprintHeld };
    // Fixed substeps of at most 50 ms, so a slow frame still covers its real time: the
    // bots, stepped by the host's timer, always do, and a struggling phone must keep up.
    const res = { moved: 0, bonked: false };
    for (let left = dt; left > 1e-4; left -= 0.05) {
      const r = stepMover(this.mover, mods, intent, Math.min(left, 0.05), W);
      res.moved += r.moved;
      res.bonked ||= r.bonked;
    }
    this.loadLb = me.info.lb + carriedLb;
    this.speed01 = Math.min(1, this.mover.speed / MAX_SPEED);
    if (carried && partner) {
      this.mover.x = partner.rx;
      this.mover.z = partner.rz;
      this.mover.y = partner.ry;
    } else if (this.started) this.myDist += res.moved;
    if (res.bonked && !wasBonk) {
      sfx.bonk();
      haptic([100, 60, 100]);
      this.hud.banner('BONK!', 'Out of gas. Streak lost. Slow down and recover.', '#ff6b5e');
      this.r.shake(0.4);
      if (this.controls.runLock) this.controls.setRunLock(false);
    }
    if (this.mover.stamina < 25 && this.started && !this.bonkShown) {
      this.bonkShown = true;
      this.showTip('low');
    }
    if (this.mover.stamina > 60) this.bonkShown = false;
    const ter = this.mover.ter;
    if (ter !== this.lastTer && this.started) {
      if (ter === Ter.WATER || ter === Ter.MUD) this.showTip('wet');
      if (ter === Ter.SAND) this.showTip('sand');
      this.lastTer = ter;
    }
    if (this.mover.grade > 0.18 && this.mover.moving) this.showTip('hill');
    if (this.mover.sprinting && this.started) this.showTip('shuffle');
    if (this.mover.shuffleT > SHUFFLE_FORM_SECONDS) this.showTip('form');

    // send state
    this.sendAcc += dt;
    if (this.sendAcc >= 1 / HOST_TICK_HZ && !this.ended) {
      this.sendAcc = 0;
      let f = 0;
      if (this.mover.sprinting) f |= C_SPRINT;
      if (this.mover.bonkT > 0) f |= C_BONK;
      if (fixing) f |= C_FIXING;
      if (this.mover.moving) f |= C_MOVING;
      this.net.send({
        t: 'st',
        x: Math.round(this.mover.x * 100) / 100,
        z: Math.round(this.mover.z * 100) / 100,
        h: Math.round(this.mover.heading * 100) / 100,
        v: Math.round(this.mover.speed * 10) / 10,
        s: Math.round(this.mover.stamina * 10) / 10,
        f,
      });
    }

    // --- render state for everybody
    me.rx = this.mover.x;
    me.rz = this.mover.z;
    me.ry = this.mover.y;
    me.rh = this.mover.heading;
    me.rv = this.mover.speed;
    const rt = now - INTERP_DELAY;
    for (const [n, p] of this.players) {
      if (n === this.me) continue;
      const s = p.samples;
      let a = s[0];
      let b = s[s.length - 1];
      for (let i = s.length - 1; i >= 0; i--) {
        if (s[i].t <= rt) {
          a = s[i];
          b = s[i + 1] ?? s[i];
          break;
        }
      }
      const span = b.t - a.t;
      const t = span > 1e-4 ? Math.min(1, Math.max(0, (rt - a.t) / span)) : 1;
      p.rx = a.x + (b.x - a.x) * t;
      p.rz = a.z + (b.z - a.z) * t;
      p.rh = a.h + angleDelta(a.h, b.h) * t;
      p.rv = a.v + (b.v - a.v) * t;
      p.ry = W.groundAt(p.rx, p.rz);
    }
    // everyone on their feet first; carried players then ride on their carrier's shoulders
    const riders: [RuckerView, RuckerView][] = [];
    for (const [, p] of this.players) {
      const v = p.view;
      if (p.flags & F_GONE) {
        v.root.visible = false;
        continue;
      }
      v.root.visible = true;
      const pf = p.info.n === this.me ? this.myFlags : p.flags;
      if (pf & F_CARRIED && p.partner >= 0) {
        const c = this.players.get(p.partner);
        if (c) {
          riders.push([c.view, v]);
          continue;
        }
      }
      v.root.position.set(p.rx, p.ry, p.rz);
      v.root.rotation.set(0, p.rh, 0);
      let pose: Pose = 'run';
      const isMe = p.info.n === this.me;
      if (isMe ? frozen : pf & F_FROZEN) pose = 'burpee';
      else if (isMe ? fixing : pf & F_FIXING) pose = 'fix';
      else if (isMe ? this.mover.bonkT > 0 : pf & F_BONK) pose = 'bonk';
      else if (pf & F_CARRYING) pose = 'carry';
      const sprint = isMe ? this.mover.sprinting : (pf & F_SPRINT) !== 0;
      const stamina = isMe ? this.mover.stamina : p.stamina;
      v.animate(dt, p.rv, sprint, pose, isMe ? this.mover.grade : this.gradeAlong(p.rx, p.rz, p.rh), {
        // tiredness only shows once the tank is getting low
        fatigue: Math.min(1, Math.max(0, (60 - stamina) / 60)),
        limp: pf & F_BLISTER ? 0.8 : pf & F_HOTSPOT ? 0.25 : 0,
      });
      const surge = (pf & F_SURGE) !== 0;
      v.setGlow(surge ? '#ffd24a' : TEAM_COLORS[p.info.team], surge ? 0.8 : pf & F_FLAG ? 0.45 : sprint ? 0.25 : 0);
    }
    for (const [carrier, rider] of riders) carrier.placeRider(rider, dt);

    // flags
    for (const f of this.flags) {
      const d = f.data;
      if (!d) continue;
      const [team, state, carrier, x, z, fallT] = d;
      void team;
      if (state === 0 && carrier >= 0) {
        if (f.parent !== carrier) {
          const c = this.players.get(carrier);
          if (c) {
            c.view.flagMount.add(f.view.group);
            f.view.group.position.set(0, 0, 0);
            f.view.group.rotation.set(0, 0, 0);
            f.parent = carrier;
          }
        }
        const c = this.players.get(carrier);
        f.view.wave(dt, c ? c.rv : 0);
      } else {
        if (f.parent !== -1) {
          this.r.dynamic.add(f.view.group);
          f.parent = -1;
        }
        const k = state === 1 ? 1 - Math.max(0, fallT) / FLAG_FALL_SECONDS : 1;
        f.view.group.position.set(x, W.groundAt(x, z) + (state === 1 ? 1.4 * (1 - k) : 0.1), z);
        f.view.group.rotation.set(0, 0, -k * (Math.PI / 2 - 0.08));
        f.view.wave(dt, state === 1 ? 6 : 0.5);
      }
    }

    // pickups (the batch itself is packed once the camera has moved, below)
    for (const v of this.pickups.values()) {
      if (v.active && v.info.k === 's' && Math.random() < dt * 8) {
        this.r.fx.sparkle(v.info.x + (Math.random() - 0.5), W.heightAt(v.info.x, v.info.z) + 1 + Math.random(), v.info.z + (Math.random() - 0.5));
      }
    }

    // footsteps and dust
    if (this.mover.moving && !carried && this.started) {
      // the detailed body reports its own foot strikes (footStep); the low-poly one doesn't
      if (!me.view.detailed) {
        this.stepAcc += dt * this.mover.speed;
        if (this.stepAcc > 2.4) {
          this.stepAcc = 0;
          this.footStep();
        }
      }
      this.fxAcc += dt;
      if (this.mover.sprinting && this.fxAcc > 0.06) {
        this.fxAcc = 0;
        const color = ter === Ter.SAND ? '#e6d2a0' : ter === Ter.GRASS ? '#9bb37a' : '#b99872';
        if (ter !== Ter.WATER) this.r.fx.dust(this.mover.x, this.mover.y, this.mover.z, color, 1);
      }
    }
    this.r.fx.update(dt);

    // camera
    const surge = (flags & F_SURGE) !== 0;
    const boost = (surge ? 1 : 0) + (this.finalPush ? 0.6 : 0);
    this.tmpV.set(me.rx, me.ry, me.rz);
    if (carried && partner) this.tmpV.set(partner.rx, partner.ry, partner.rz);
    this.r.follow(this.tmpV, this.mover.heading, this.mover.speed, dt, this.mover.sprinting, boost);
    const nextCp = me.cpNext;
    this.r.worldView.update(dt, this.clock, nextCp, this.r.camera, this.tmpV);
    this.pickupBatch?.update(dt, this.clock, this.r.camera);

    // --- HUD
    this.hud.tick(dt);
    this.hud.setScore(me.score);
    this.hud.setStamina(this.mover.stamina);
    sfx.heartbeat(dt, this.started ? heartFrom(this.mover.stamina) : 0);
    this.updateSound(dt, { carried, frozen, hasFlag });
    const chips: { cls: string; text: string }[] = [];
    if (me.streak > 0) chips.push({ cls: 'streak', text: `STREAK ×${(1 + STREAK_STEP_BONUS * me.streak).toFixed(2).replace(/0$/, '')}` });
    if (hasFlag) chips.push({ cls: 'flag', text: `FLAG ×${FLAG_SCORE_MUL}` });
    if (surge) chips.push({ cls: 'surge', text: 'SURGE ×2' });
    if (this.finalPush) chips.push({ cls: 'final', text: 'FINAL PUSH ×2' });
    if (carrying) chips.push({ cls: 'carry', text: `CARRY +${this.unit === 'kg' ? Math.round(carriedLb * 0.4536) + 'KG' : Math.round(carriedLb) + 'LB'}` });
    this.hud.setChips(chips);
    const extra: { cls: string; html: string }[] = [];
    if (carried) extra.push({ cls: 'wet', html: `${ICON.carry}BEING CARRIED · RECOVERING` });
    if (frozen) extra.push({ cls: 'hot', html: `${ICON.flag}BURPEES!` });
    if (this.mover.sprinting && this.mover.shuffleT > SHUFFLE_FORM_SECONDS) extra.push({ cls: 'hot', html: `${ICON.run}FORM BREAKING · EASE TO A MARCH` });
    this.hud.setStatus(
      { hotT: me.hotT, hotspot, blister, electro: (flags & F_ELECTRO) !== 0, wet: (flags & F_WET) !== 0, fixing },
      extra,
    );
    const pace = fmtPace(this.unit, this.mover.speed);
    this.hud.setStats(`PACE ${pace}${paceUnit(this.unit)} · ${distIn(this.unit, this.myDist).toFixed(2)} ${this.unit === 'kg' ? 'KM' : 'MI'} · ${packLabel(me.info.unit, me.info.w)}`);
    this.hud.speedLines(this.mover.sprinting ? 0.35 + boost * 0.4 + me.streak * 0.04 : boost * 0.3);

    // flag falling alert with direction
    const myTeam = this.myTeam;
    const myFlagData = this.flags[this.mode === 'rivals' ? myTeam : 0]?.data;
    if (myFlagData && myFlagData[1] === 1) {
      const dx = myFlagData[3] - this.mover.x;
      const dz = myFlagData[4] - this.mover.z;
      const dm = Math.hypot(dx, dz);
      this.hud.alert(dm < 8 ? 'FLAG FALLING! YOU GOT IT!' : `FLAG FALLING! ${Math.round(dm)} m`);
    } else if (this.flagFalling) {
      this.flagFalling = false;
      this.hud.alert(null);
    }

    // compass toward next checkpoint
    const cp = W.checkpoints[nextCp];
    if (cp) {
      const ang = Math.atan2(cp.x - this.mover.x, cp.z - this.mover.z);
      const rel = angleDelta(yaw, ang);
      const d = Math.hypot(cp.x - this.mover.x, cp.z - this.mover.z);
      const label = `${nextCp === 0 ? 'FINISH LINE' : `CP ${nextCp} · ${cp.name.toUpperCase()}`} · ${distIn(this.unit, d).toFixed(2)} ${this.unit === 'kg' ? 'km' : 'mi'}`;
      this.hud.compass(-rel, label, this.started && !this.ended);
    }

    // cadre
    if (this.cadreState) {
      const leftC = this.cadreState.ends - this.time;
      let c = this.cadreState;
      if (c.type === 'race') {
        // count the time hack down in the player's own units
        const togo = Math.max(0, HACK_MILES / MI_PER_UNIT - (this.myDist - this.hackFrom));
        const u = this.unit === 'kg' ? 'km' : 'mi';
        const goal = this.unit === 'kg' ? `${(HACK_MILES * KM_PER_MI).toFixed(1)} km` : HACK_MILES === 1 ? 'mile' : `${HACK_MILES} mi`;
        c = { ...c, text: `TIME HACK: next ${goal} under 13:30. ${distIn(this.unit, togo).toFixed(2)} ${u} to go. Shuffle, don't run!` };
      }
      this.hud.cadre(c, leftC, this.cadreDoneLocal);
    } else this.hud.cadre(null, 0, false);

    // leaderboard + overtakes
    const rows = [...this.players.values()].map((p) => ({ n: p.info.n, name: p.info.name, team: p.info.team, score: p.score, me: p.info.n === this.me }));
    let teams: { team: number; score: number }[] | null = null;
    if (this.mode === 'rivals') {
      teams = [0, 1].map((t) => ({ team: t, score: rows.filter((r) => r.team === t).reduce((s, r) => s + r.score, 0) }));
    }
    this.hud.setBoard(rows, teams);
    // Place counts only rivals strictly ahead on whole points, so ruckers walking
    // side by side (ties, sub-point jitter) don't trade a string of "overtakes".
    const mine = Math.floor(rows.find((r) => r.me)?.score ?? 0);
    const place = 1 + rows.filter((r) => !r.me && Math.floor(r.score) > mine).length;
    if (this.started && this.lastPlace && place < this.lastPlace && this.time > 5 && this.time - this.overtakeAt > 1.5) {
      this.overtakeAt = this.time;
      sfx.overtake();
      this.pop(`▲ #${place}`, '#8ff0a8');
      if (place === 1 && this.time - this.leadAt > 12) {
        this.leadAt = this.time;
        this.hud.feed('You took the lead!', '#ffd24a');
      }
    }
    this.lastPlace = place;

    // minimap (15 fps)
    this.mapAcc += dt;
    if (this.mapAcc > 1 / 15) {
      this.mapAcc = 0;
      const dots: MapDot[] = [...this.players.values()]
        .filter((p) => !(p.flags & F_GONE))
        .map((p) => ({ x: p.rx, z: p.rz, color: TEAM_COLORS[p.info.team], me: p.info.n === this.me, heading: p.rh }));
      for (const f of this.flags) {
        if (f.data) dots.push({ x: f.data[3], z: f.data[4], color: TEAM_COLORS[f.data[0]], flag: true });
      }
      const pk = [...this.pickups.values()]
        .filter((v) => v.active)
        .map((v) => ({ x: v.info.x, z: v.info.z, color: v.info.k === 'w' ? '#5fc8ff' : v.info.k === 'e' ? '#ffab4a' : '#ffd24a' }));
      this.hud.map.draw(dots, pk, nextCp);
    }

    // action context for touch buttons
    let canCarry = false;
    let canPass = false;
    for (const [n, p] of this.players) {
      if (n === this.me || p.info.team !== myTeam || p.flags & F_GONE) continue;
      const d = dist2(p.rx, p.rz, this.mover.x, this.mover.z);
      if (d < CARRY_RADIUS * CARRY_RADIUS && !(p.flags & (F_CARRIED | F_CARRYING)) && (p.flags & F_BONK || p.stamina < CARRY_LOW_STAMINA || p.info.bot)) canCarry = true;
      if (d < FLAG_PASS_RADIUS * FLAG_PASS_RADIUS && !(p.flags & (F_BONK | F_CARRIED | F_FROZEN))) canPass = true;
    }
    const fixP = me.fixProg;
    this.controls.setContext({
      canCarry: canCarry && !carrying && !carried && this.mover.bonkT <= 0,
      carrying,
      carried,
      hasFlag,
      canPass: hasFlag && canPass,
      needsFix: hotspot || blister,
      urgentFix: hotspot && me.hotT < 4,
      fixProgress: fixing ? Math.min(1, fixP) : 0,
    });
  }

  finish() {
    this.ended = true;
    this.controls.setEnabled(false);
    this.hud.alert(null);
    this.hud.cadre(null, 0, false);
    sfx.endMatch();
  }

  dispose() {
    this.disposed = true;
    this.controls.setEnabled(false);
    this.hud.show(false);
    sfx.endMatch();
    for (const p of this.players.values()) {
      this.r.dynamic.remove(p.view.root);
      p.view.dispose();
    }
    for (const f of this.flags) f.view.group.removeFromParent();
    for (const v of this.pickups.values()) this.r.dynamic.remove(v.group);
    this.pickupBatch?.dispose();
    this.r.dynamic.clear();
  }

  /** Footstep sound (and splash) for the local player, in step with the feet. */
  private footStep() {
    if (!this.started || !this.mover.moving || this.myFlags & F_CARRIED) return;
    const ter = this.mover.ter;
    sfx.step(ter, this.mover.sprinting, this.loadLb, this.speed01);
    if (ter === Ter.WATER || ter === Ter.MUD) this.r.fx.splash(this.mover.x, this.mover.y, this.mover.z, ter === Ter.MUD);
  }

  /** Breathing, the flag on your back, burpees, and the ambience around you. */
  private updateSound(dt: number, s: { carried: boolean; frozen: boolean; hasFlag: boolean }) {
    const m = this.mover;
    const effort = effortFrom({
      started: this.started && !this.ended,
      moving: m.moving,
      speed01: this.speed01,
      sprint: m.sprinting,
      grade: m.grade,
      loadLb: this.loadLb,
      carried: s.carried,
      frozen: s.frozen,
    });
    this.effortS = smoothEffort(this.effortS, effort, dt);
    const around = audioScene(this.world, this.r.quality).at(m.x, m.z);
    sfx.surroundings(around);
    sfx.body({
      effort: this.effortS,
      fatigue: this.started ? fatigueFrom(m.stamina) : 0,
      flagSpeed: s.hasFlag ? this.speed01 : -1,
      cheer: this.started ? cheerFrom(around.crowdDist, m.moving) : 0,
    });
    if (s.frozen && this.started) {
      this.burpeeT -= dt;
      if (this.burpeeT <= 0) {
        this.burpeeT = 1.15;
        sfx.burpee();
      }
    } else this.burpeeT = 0.3;
  }

  /** Slope along a heading (rise over run), for other players' lean into hills. */
  private gradeAlong(x: number, z: number, h: number): number {
    const dx = Math.sin(h) * 1.5;
    const dz = Math.cos(h) * 1.5;
    return (this.world.groundAt(x + dx, z + dz) - this.world.groundAt(x - dx, z - dz)) / 3;
  }

  myScoreText(): string {
    const me = this.players.get(this.me)!;
    return `${fmtInt(scoreIn(this.unit, me.score))} ${scoreUnit(this.unit)}`;
  }

  static esc = esc;
}
