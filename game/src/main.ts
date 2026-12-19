// App shell: screens, connection lifecycle and the render loop.
import './styles.css';
import { audioScene } from './audio/scene';
import { sfx } from './audio/sfx';
import { Match } from './game/match';
import { Net, type NetStatus, normalizeRoomCode } from './net/net';
import { RUCKER_IDS, preloadRuckers } from './render/assets';
import { GameRenderer, detectQuality } from './render/scene';
import { loadLogo } from './render/textures';
import { PROTOCOL_VERSION, type Unit } from './shared/constants';
import type { Mode, ServerMsg } from './shared/protocol';
import { getWorld } from './shared/world';
import {
  type LeadPayload,
  type Settings,
  flushLeadQueue,
  gateUnlocked,
  loadSettings,
  loadStats,
  loadTips,
  saveSettings,
  saveStats,
  saveTips,
  setGateUnlocked,
  submitLead,
} from './storage';
import { Controls } from './ui/controls';
import { Hud } from './ui/hud';
import * as S from './ui/screens';

type View = 'title' | 'gate' | 'setup' | 'join' | 'howto' | 'connecting' | 'lobby' | 'match' | 'results' | 'message' | 'pause';

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function callsignFrom(name: string): string {
  const first = name.trim().split(/\s+/)[0] || 'Rucker';
  return first.slice(0, 14);
}

function readParams(): { invite: string | null; challenge: S.Challenge | null } {
  const p = new URLSearchParams(location.search);
  const roomRaw = p.get('room');
  const room = roomRaw ? normalizeRoomCode(roomRaw) : '';
  let challenge: S.Challenge | null = null;
  const c = Number(p.get('c'));
  if (Number.isFinite(c) && c > 0 && c < 100000) {
    const unit: Unit = p.get('u') === 'kg' ? 'kg' : 'lb';
    const name = (p.get('n') || 'A rucker').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'A rucker';
    const w = Math.max(0, Math.min(3, Math.round(Number(p.get('w')) || 0)));
    challenge = { name, score: Math.round(c), unit, w };
  }
  return { invite: room.length === 5 ? room : null, challenge };
}

class App {
  readonly world = getWorld();
  readonly canvas = document.getElementById('game') as HTMLCanvasElement;
  readonly renderer: GameRenderer;
  readonly hud: Hud;
  readonly controls: Controls;
  settings: Settings = loadSettings();
  stats = loadStats();
  tips = loadTips();
  net: Net | null = null;
  match: Match | null = null;
  view: View = 'title';
  lobbyState: S.LobbyState | null = null;
  lobbyScreen: S.LobbyScreen | null = null;
  results: S.ResultsScreen | null = null;
  myId = '';
  invite: string | null;
  challenge: S.Challenge | null;
  paused = false;
  menuT = Math.random() * 100;
  last = performance.now();
  touch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  private gen = 0;
  private lastMsgAt = 0;

  constructor() {
    const { invite, challenge } = readParams();
    this.invite = invite;
    this.challenge = challenge;
    this.renderer = new GameRenderer(this.canvas, this.world, detectQuality());
    this.renderer.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // dev builds only: lets test scripts reach the renderer and match (camera framing, state)
    if (import.meta.env.DEV) (window as unknown as { __rr: unknown }).__rr = this;
    this.hud = new Hud(this.world);
    this.hud.show(false);
    this.controls = new Controls(this.canvas);
    this.controls.touchMode = this.touch;
    this.controls.setEnabled(false);
    this.controls.onPause = () => this.togglePause();
    this.hud.pauseBtn.addEventListener('click', () => this.togglePause());
    this.hud.muteBtn.addEventListener('click', () => this.toggleSound());
    this.applyAudio();

    const unlock = () => {
      sfx.unlock();
      this.applyAudio();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.controls.touchMode) {
          this.controls.touchMode = true;
          this.controls.setEnabled(this.controls.enabled);
        }
      },
      { passive: true },
    );
    document.getElementById('ui')!.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) sfx.click();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.view === 'match' && this.net?.role === 'solo' && !this.paused && this.match && !this.match.ended) this.pause();
    });
    window.addEventListener('beforeunload', () => this.net?.close());
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted) this.net?.close();
    });
    // Guests: the host sends something at least every 3 s. Silence means it is gone.
    window.setInterval(() => {
      const n = this.net;
      if (!n || (n.role === 'host' && !n.usesServer) || n.role === 'solo') return;
      if (performance.now() - this.lastMsgAt > 12000) {
        this.forgetInvite();
        this.goTitle('Lost the connection to the room. The host may have closed the game.');
      }
    }, 2000);
    void flushLeadQueue();
    this.goTitle();
    requestAnimationFrame(this.frame);
  }

  // --- render loop ---------------------------------------------------------------

  private frame = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    try {
      if (this.match) {
        if (!(this.paused && this.net?.role === 'solo')) this.match.update(dt);
      } else {
        this.menuT += dt;
        this.renderer.orbit(this.menuT, dt);
        this.renderer.worldView.update(dt, this.menuT, -1, this.renderer.camera);
        this.renderer.fx.update(dt);
        const c = this.renderer.camera.position;
        sfx.surroundings(audioScene(this.world, this.renderer.quality).at(c.x, c.z), 0.6);
      }
      sfx.update();
      this.renderer.render(dt);
    } catch (e) {
      console.error(e);
    }
    requestAnimationFrame(this.frame);
  };

  // --- settings / audio --------------------------------------------------------------

  private applyAudio() {
    sfx.setSfx(this.settings.sfx);
    sfx.setMusic(this.settings.music);
    this.hud.setMuted(!this.settings.sfx && !this.settings.music);
    saveSettings(this.settings);
  }

  private toggleSound(): boolean {
    const on = !(this.settings.sfx || this.settings.music);
    this.settings.sfx = on;
    this.settings.music = on;
    this.applyAudio();
    return on;
  }

  // --- navigation ------------------------------------------------------------------------

  /** Close any connection / match and reset to a clean state. */
  private teardown() {
    this.gen++;
    this.net?.close();
    this.net = null;
    this.match?.dispose();
    this.match = null;
    this.results?.dispose();
    this.results = null;
    this.lobbyScreen = null;
    this.lobbyState = null;
    this.myId = '';
    this.paused = false;
    this.controls.setEnabled(false);
    this.hud.show(false);
    sfx.endMatch();
  }

  goTitle(notice?: string) {
    this.teardown();
    this.view = 'title';
    S.showTitle({
      invite: this.invite,
      challenge: this.challenge,
      stats: this.stats,
      unit: this.settings.unit,
      soundOn: this.settings.sfx || this.settings.music,
      notice,
      onSolo: () => this.requireGate(() => this.showSetup()),
      onCreate: () => this.requireGate(() => void this.createRoom()),
      onJoin: (code) =>
        this.requireGate(() => {
          if (code) void this.joinRoom(code);
          else this.showJoin();
        }),
      onHowTo: () => this.showHowTo(() => this.goTitle()),
      onSound: () => this.toggleSound(),
    });
  }

  private forgetInvite() {
    if (this.invite) {
      this.invite = null;
      history.replaceState(null, '', location.pathname);
    }
  }

  private requireGate(next: () => void) {
    if (gateUnlocked()) {
      next();
      return;
    }
    this.view = 'gate';
    S.showGate({
      name: '',
      onSubmit: async (r) => {
        const payload: LeadPayload = {
          name: r.name.slice(0, 80),
          email: r.email.slice(0, 254),
          marketing: r.marketing,
          consentText: S.CONSENT_TEXT,
          privacyVersion: S.PRIVACY_VERSION,
          locale: (navigator.language || '').slice(0, 20),
          source: this.invite ? 'invite' : this.challenge ? 'challenge' : 'direct',
          website: r.website,
        };
        await Promise.race([submitLead(payload), sleep(3500)]);
        setGateUnlocked();
        if (!this.settings.name) this.settings.name = callsignFrom(r.name);
        saveSettings(this.settings);
        next();
      },
      onBack: () => this.goTitle(),
    });
  }

  private showHowTo(back: () => void) {
    const prev = this.view;
    this.view = 'howto';
    S.showHowTo({
      touch: this.controls.touchMode,
      unit: this.settings.unit,
      onBack: () => {
        this.view = prev;
        back();
      },
    });
  }

  private showSetup() {
    this.view = 'setup';
    S.showSetup({
      settings: this.settings,
      onStart: (s) => {
        this.settings = s;
        saveSettings(s);
        this.startSolo();
      },
      onBack: () => this.goTitle(),
    });
  }

  private showJoin() {
    this.view = 'join';
    S.showJoin({ onJoin: (code) => void this.joinRoom(code), onBack: () => this.goTitle() });
  }

  // --- connections --------------------------------------------------------------------------

  private hello(net: Net) {
    const s = this.settings;
    net.send({ t: 'hello', v: PROTOCOL_VERSION, name: s.name || 'Rucker', w: s.w, unit: s.unit, sid: net.sid });
  }

  private attach(net: Net) {
    this.net = net;
    this.lastMsgAt = performance.now();
    const gen = this.gen;
    net.onMessage = (m) => {
      if (gen === this.gen) this.onMessage(m);
    };
    net.onStatus = (st) => {
      if (gen === this.gen) this.onStatus(st);
    };
    this.hello(net);
  }

  /** Start downloading the character models as soon as someone heads for a match. */
  private warmModels() {
    preloadRuckers(RUCKER_IDS.map((_, i) => i));
  }

  private startSolo() {
    this.warmModels();
    const s = this.settings;
    if (this.net?.role === 'solo') {
      // reuse the local host between rounds
      this.results?.dispose();
      this.results = null;
      this.net.send({ t: 'set', name: s.name, w: s.w, unit: s.unit });
    } else {
      this.teardown();
      this.attach(Net.solo());
    }
    this.net!.send({ t: 'cfg', mode: s.mode });
    this.net!.send({ t: 'go' });
  }

  private async createRoom() {
    this.warmModels();
    this.teardown();
    const gen = this.gen;
    this.view = 'connecting';
    const setText = S.showConnecting('Opening your room…', () => this.goTitle());
    try {
      const net = await Net.createRoom((st) => {
        if (gen === this.gen && st.msg && st.kind === 'connecting') setText(st.msg);
      });
      if (gen !== this.gen) {
        net.close();
        return;
      }
      this.attach(net);
      this.openLobby();
    } catch (e) {
      if (gen !== this.gen) return;
      this.view = 'message';
      S.showMessage({ title: "Couldn't open a room", text: (e as Error).message, button: 'Back', onOk: () => this.goTitle() });
    }
  }

  private async joinRoom(code: string) {
    this.warmModels();
    this.teardown();
    const gen = this.gen;
    this.view = 'connecting';
    const setText = S.showConnecting(`Finding room ${code}…`, () => this.goTitle());
    try {
      const net = await Net.joinRoom(code, (st) => {
        if (gen === this.gen && st.msg && st.kind === 'connecting') setText(st.msg);
      });
      if (gen !== this.gen) {
        net.close();
        return;
      }
      this.attach(net);
      this.openLobby();
    } catch (e) {
      if (gen !== this.gen) return;
      this.forgetInvite();
      this.view = 'message';
      S.showMessage({ title: "Couldn't join", text: (e as Error).message, button: 'Back', onOk: () => this.goTitle() });
    }
  }

  private onStatus(st: NetStatus) {
    if (st.kind === 'error' && st.msg) S.toast(st.msg, 4000);
    if (st.kind === 'closed') {
      this.forgetInvite();
      this.goTitle(st.msg || 'Disconnected.');
    }
  }

  private openLobby() {
    const net = this.net;
    if (!net) return;
    this.results?.dispose();
    this.results = null;
    this.view = 'lobby';
    this.lobbyScreen = new S.LobbyScreen(net.room, this.settings, {
      onPack: (unit, w) => {
        this.settings.unit = unit;
        this.settings.w = w;
        saveSettings(this.settings);
        this.net?.send({ t: 'set', w, unit });
      },
      onName: (name) => {
        this.settings.name = name;
        saveSettings(this.settings);
        this.net?.send({ t: 'set', name });
      },
      onReady: (ready) => this.net?.send({ t: 'set', ready }),
      onMode: (mode: Mode) => {
        this.settings.mode = mode;
        saveSettings(this.settings);
        this.net?.send({ t: 'cfg', mode });
      },
      onBots: (bots) => this.net?.send({ t: 'cfg', bots }),
      onStart: () => this.net?.send({ t: 'go' }),
      onLeave: () => {
        this.forgetInvite();
        this.goTitle();
      },
    });
    if (this.lobbyState) this.lobbyScreen.update(this.lobbyState, this.myId);
  }

  // --- messages from the host ------------------------------------------------------------------

  private onMessage(m: ServerMsg) {
    this.lastMsgAt = performance.now();
    switch (m.t) {
      case 'welcome':
        this.myId = m.id;
        break;
      case 'lobby':
        this.lobbyState = m;
        if (this.view === 'lobby') this.lobbyScreen?.update(m, this.myId);
        if (this.view === 'results') this.results?.lobbyOpen(m.phase === 'lobby');
        break;
      case 'start':
        this.startMatch(m);
        break;
      case 'snap':
        this.match?.onSnapshot(m.tm, m.ps, m.fl, m.pk, m.cadre);
        break;
      case 'ev':
        this.match?.onEvents(m.e);
        break;
      case 'end':
        this.endMatch(m);
        break;
      case 'err':
        if (m.code === 'full' || m.code === 'version' || m.code === 'notfound') {
          this.forgetInvite();
          this.goTitle(m.msg);
        } else S.toast(m.msg);
        break;
      case 'pong':
        break;
    }
  }

  private startMatch(m: Extract<ServerMsg, { t: 'start' }>) {
    if (!this.net) return;
    this.results?.dispose();
    this.results = null;
    this.match?.dispose();
    S.clearUi();
    this.paused = false;
    this.view = 'match';
    this.match = new Match({
      world: this.world,
      renderer: this.renderer,
      hud: this.hud,
      controls: this.controls,
      net: this.net,
      unit: this.settings.unit,
      start: m,
      tipsSeen: this.tips,
      onTipSeen: () => saveTips(this.tips),
      touch: this.controls.touchMode,
    });
  }

  private endMatch(m: Extract<ServerMsg, { t: 'end' }>) {
    const match = this.match;
    if (!match) return;
    match.finish();
    if (this.paused) {
      this.paused = false;
      S.clearUi();
    }
    this.hud.banner('TIME!', 'Round complete', '#ffd24a');
    sfx.timeUp();
    const me = m.rows.find((r) => r.id === this.myId);
    const prevBest = this.stats.best;
    if (me) {
      const won = m.mode === 'rivals' ? m.winner === me.team : me.place === 1;
      this.stats = {
        rounds: this.stats.rounds + 1,
        total: this.stats.total + me.score,
        best: Math.max(this.stats.best, me.score),
        distU: this.stats.distU + me.distU,
        wins: this.stats.wins + (won ? 1 : 0),
      };
      saveStats(this.stats);
    }
    window.setTimeout(() => {
      if (this.match !== match) return;
      match.dispose();
      this.match = null;
      this.showResults(m, prevBest);
    }, 1700);
  }

  private showResults(m: Extract<ServerMsg, { t: 'end' }>, prevBest: number) {
    const role = this.net?.role ?? 'solo';
    this.view = 'results';
    this.results = new S.ResultsScreen({
      rows: m.rows,
      teams: m.teams,
      winner: m.winner,
      mode: m.mode,
      dur: m.dur,
      myId: this.myId,
      unit: this.settings.unit,
      role,
      prevBest,
      playUrl: location.origin,
      onAgain: () => {
        if (role === 'solo') this.showSetup();
        else {
          this.net?.send({ t: 'again' });
          this.openLobby();
        }
      },
      onLobby: () => this.openLobby(),
      onMenu: () => {
        this.forgetInvite();
        this.goTitle();
      },
    });
    if (this.lobbyState) this.results.lobbyOpen(this.lobbyState.phase === 'lobby');
  }

  // --- pause -------------------------------------------------------------------------------------

  private togglePause() {
    if (this.view === 'pause') this.resume();
    else if (this.view === 'match' && this.match && !this.match.ended) this.pause();
  }

  private pause() {
    if (!this.match) return;
    const role = this.net?.role ?? 'solo';
    this.paused = true;
    this.view = 'pause';
    if (role === 'solo') {
      this.net?.setPaused(true);
      this.match.setPaused(true);
    }
    this.controls.setEnabled(false);
    this.showPauseMenu();
  }

  private showPauseMenu() {
    const role = this.net?.role ?? 'solo';
    S.showPause({
      solo: role === 'solo',
      role,
      settings: this.settings,
      onResume: () => this.resume(),
      onToggle: (k) => {
        this.settings[k] = !this.settings[k];
        this.applyAudio();
      },
      onHowTo: () => this.showHowTo(() => this.showPauseMenu()),
      onLeave: () => {
        this.forgetInvite();
        this.goTitle();
      },
    });
    this.view = 'pause';
  }

  private resume() {
    if (!this.match) return;
    this.paused = false;
    this.view = 'match';
    S.clearUi();
    if (this.net?.role === 'solo') {
      this.net.setPaused(false);
      this.match.setPaused(false);
    }
    if (!this.match.ended) this.controls.setEnabled(true);
  }
}

function boot() {
  const loading = document.getElementById('loading');
  const fail = (text: string) => {
    if (loading) loading.innerHTML = `<img src="/brand-mark.webp" alt="" /><div style="max-width:320px;text-align:center;line-height:1.4">${text}</div>`;
  };
  try {
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) {
      fail('Your browser cannot show 3D graphics (WebGL is off or unsupported). Try an updated Chrome, Safari or Firefox.');
      return;
    }
    void loadLogo();
    new App();
    if (loading) {
      loading.style.opacity = '0';
      window.setTimeout(() => loading.remove(), 450);
    }
  } catch (e) {
    console.error(e);
    fail('Something went wrong while loading the game. Please refresh the page.');
  }
}

boot();
