// Menu screens (DOM overlays above the 3D scene). Each show* call replaces the #ui layer.
import { sfx } from '../audio/sfx';
import { KG_WEIGHTS, LB_WEIGHTS, MATCH_SECONDS, TEAM_COLORS, TEAM_NAMES, WALK_SPEED, WEIGHT_LABELS, type Unit } from '../shared/constants';
import { fmtAvgPace, fmtDist, fmtInt, ordinal, packLabel, packLb, paceUnit, scoreIn, scoreUnit, scoreUnitLong, tierFor } from '../shared/format';
import { loadFactor, weightSpeedMul } from '../shared/physics';
import type { LobbyPlayer, Mode, Phase, ResultRow, TeamResult } from '../shared/protocol';
import type { LifetimeStats, Settings } from '../storage';
import { canvasToBlob, renderCard } from './card';
import { esc } from './hud';
import { ICON } from './icons';

export const PRIVACY_VERSION = '2026-12-16';
export const CONSENT_TEXT =
  'Yes, email me rucking tips, event invites and news from Rucking Revolution. I can unsubscribe at any time.';

const uiRoot = () => document.getElementById('ui')!;

function mount(html: string, cls = 'screen dim'): HTMLElement {
  const root = uiRoot();
  root.innerHTML = '';
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  root.appendChild(el);
  return el;
}

export function clearUi() {
  uiRoot().innerHTML = '';
}

let toastTimer = 0;
export function toast(text: string, ms = 2800) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.appendChild(t);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), ms);
}

function on(root: HTMLElement, action: string, fn: (el: HTMLElement) => void) {
  root.querySelectorAll<HTMLElement>(`[data-a="${action}"]`).forEach((el) => el.addEventListener('click', () => fn(el)));
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

// --- shared pickers -------------------------------------------------------------

function weightsHtml(unit: Unit, w: number): string {
  return WEIGHT_LABELS.map((lbl, i) => {
    const v = unit === 'kg' ? KG_WEIGHTS[i] : LB_WEIGHTS[i];
    const base = unit === 'kg' ? KG_WEIGHTS[0] : LB_WEIGHTS[0];
    const mul = v / base;
    return `<button class="wt${i === w ? ' on' : ''}" data-i="${i}" aria-pressed="${i === w}" aria-label="${v} ${unit} ${lbl}">
      <div class="plate"></div><div class="kg">${v}<small style="font-size:15px"> ${unit}</small></div>
      <div class="lbl">${lbl}</div><div class="pts">×${mul % 1 ? mul.toFixed(1) : mul} pts/mi</div></button>`;
  }).join('');
}

function weightNoteHtml(unit: Unit, w: number): string {
  const lb = packLb(unit, w);
  const pts = Math.round((lb / 45) * 100);
  const drain = Math.round((loadFactor(lb) / loadFactor(45)) * 100);
  const speed = Math.round((weightSpeedMul(lb) / weightSpeedMul(10)) * 100);
  return `<div class="meter"><b>Points / mile</b><i style="--v:${pts}%;--c:var(--gold)"></i></div>
    <div class="meter"><b>Stamina drain</b><i style="--v:${drain}%;--c:var(--red-hot)"></i></div>
    <div class="meter"><b>Top speed</b><i style="--v:${speed}%;--c:var(--water)"></i></div>`;
}

const MODE_INFO: Record<Mode, { name: string; blurb: string }> = {
  team: { name: 'Squad', blurb: 'One team, one flag. Carry it, pass it, never let it touch the ground.' },
  rivals: { name: 'Rivals', blurb: 'Red vs Blue. Each team guards its own flag. Most pound-miles wins.' },
};

function modesHtml(mode: Mode): string {
  return (['team', 'rivals'] as Mode[])
    .map((m) => `<button class="mode${m === mode ? ' on' : ''}" data-m="${m}" aria-pressed="${m === mode}"><strong>${MODE_INFO[m].name}</strong><span>${MODE_INFO[m].blurb}</span></button>`)
    .join('');
}

function unitToggleHtml(unit: Unit): string {
  return `<div class="unit-toggle" role="group" aria-label="Units"><button data-u="lb" class="${unit === 'lb' ? 'on' : ''}">LB · MI</button><button data-u="kg" class="${unit === 'kg' ? 'on' : ''}">KG · KM</button></div>`;
}

/** Wires a weights grid + note + unit toggle inside root; calls back on change. */
function wirePack(root: HTMLElement, get: () => { unit: Unit; w: number }, set: (unit: Unit, w: number) => void) {
  const grid = root.querySelector<HTMLElement>('.weights')!;
  const note = root.querySelector<HTMLElement>('.weight-note')!;
  const redraw = () => {
    const { unit, w } = get();
    grid.innerHTML = weightsHtml(unit, w);
    note.innerHTML = weightNoteHtml(unit, w);
    root.querySelectorAll<HTMLElement>('.unit-toggle button').forEach((b) => b.classList.toggle('on', b.dataset.u === unit));
  };
  grid.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.wt');
    if (!b) return;
    const { unit } = get();
    set(unit, Number(b.dataset.i));
    redraw();
  });
  root.querySelectorAll<HTMLElement>('.unit-toggle button').forEach((b) =>
    b.addEventListener('click', () => {
      const { w } = get();
      set(b.dataset.u === 'kg' ? 'kg' : 'lb', w);
      redraw();
    }),
  );
  redraw();
}

// --- title -----------------------------------------------------------------------

export interface Challenge {
  name: string;
  score: number;
  unit: Unit;
  w: number;
}

export interface TitleOpts {
  invite: string | null;
  challenge: Challenge | null;
  stats: LifetimeStats;
  unit: Unit;
  soundOn: boolean;
  notice?: string;
  onSolo(): void;
  onCreate(): void;
  onJoin(code: string | null): void;
  onHowTo(): void;
  onSound(): boolean;
}

export function showTitle(o: TitleOpts) {
  const st = o.stats;
  const ch = o.challenge;
  const el = mount(
    `<div class="title-wrap">
      <img class="title-logo" src="/brand-mark.webp" alt="Rucking Revolution" width="92" height="92" />
      <h1 class="wordmark">RUCK <span>RUSH</span></h1>
      <div class="tagline">Carry weight. Cover ground. Never drop the flag.</div>
      ${o.notice ? `<div class="invite-card" role="alert">${esc(o.notice)}</div>` : ''}
      ${o.invite ? `<div class="invite-card">You're invited to ruck in room <strong>${esc(o.invite)}</strong></div>` : ''}
      ${
        ch
          ? `<div class="invite-card"><strong>${esc(ch.name)}</strong> carried <strong>${fmtInt(ch.score)} ${scoreUnit(ch.unit)}</strong> with a ${packLabel(ch.unit, ch.w)} pack. Think you can carry more?</div>`
          : ''
      }
      <div class="title-buttons">
        ${o.invite ? `<button class="btn big gold block" data-a="invite"><span>JOIN ROOM ${esc(o.invite)}</span></button>` : ''}
        <button class="btn big block${o.invite ? ' secondary' : ''}" data-a="solo"><span class="btn-col">${ch ? 'TAKE THE CHALLENGE' : 'PLAY SOLO'}<span class="sub">You + a bot squad · 4-minute round</span></span></button>
        <button class="btn block secondary" data-a="create"><span class="btn-col">PLAY WITH FRIENDS<span class="sub">Create a room · share the link</span></span></button>
        <div class="title-row">
          <button class="chip-btn" data-a="join">Join with code</button>
          <button class="chip-btn" data-a="howto">How to play</button>
          <button class="chip-btn" data-a="sound" aria-pressed="${o.soundOn}">Sound: ${o.soundOn ? 'on' : 'off'}</button>
        </div>
      </div>
      ${
        st.rounds
          ? `<div class="lifetime">BEST ${fmtInt(scoreIn(o.unit, st.best))} ${scoreUnit(o.unit)} · ${st.rounds} ROUND${st.rounds === 1 ? '' : 'S'} · ${fmtInt(scoreIn(o.unit, st.total))} ${scoreUnit(o.unit)} CARRIED</div>`
          : ''
      }
      <div class="title-foot">A game by <a href="https://ruckingrevolution.org" target="_blank" rel="noopener">Rucking Revolution</a> · <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></div>
    </div>`,
    'screen title-screen',
  );
  on(el, 'solo', () => o.onSolo());
  on(el, 'create', () => o.onCreate());
  on(el, 'invite', () => o.onJoin(o.invite));
  on(el, 'join', () => o.onJoin(null));
  on(el, 'howto', () => o.onHowTo());
  on(el, 'sound', (b) => {
    const now = o.onSound();
    b.textContent = `Sound: ${now ? 'on' : 'off'}`;
    b.setAttribute('aria-pressed', String(now));
  });
}

// --- email gate ------------------------------------------------------------------

export interface GateResult {
  name: string;
  email: string;
  marketing: boolean;
  website: string;
}

export function showGate(o: { name: string; onSubmit(r: GateResult): Promise<void>; onBack(): void }) {
  const el = mount(`<div class="panel gate">
      <div class="row" style="gap:14px;align-items:center">
        <img src="/brand-mark.webp" alt="" width="54" height="54" style="flex:none" />
        <div><div class="eyebrow">Free · one-time sign-up</div><h2 style="margin:2px 0 0">Unlock Ruck Rush</h2></div>
      </div>
      <p class="muted small" style="margin:10px 0 14px">Tell us who's rucking, then you're straight onto the trail.</p>
      <form class="stack" novalidate>
        <label class="field">Name<input name="name" autocomplete="given-name" maxlength="40" required value="${esc(o.name)}" /></label>
        <label class="field">Email<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required spellcheck="false" autocapitalize="off" /></label>
        <label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off" /></label>
        <label class="check"><input type="checkbox" name="marketing" /><span>${esc(CONSENT_TEXT)} <span class="muted">(optional)</span></span></label>
        <div class="err" role="alert"></div>
        <button class="btn big block" type="submit"><span>UNLOCK &amp; PLAY</span></button>
        <p class="tiny" style="margin:0">
          Rucking Revolution uses your name and email to unlock the game and keep a record of players. We only send you
          marketing emails if you tick the box above. Your email is never shown to other players; your callsign is.
          Multiplayer connects players' browsers directly, so your IP address is visible to the other players and to our
          connection service. Read the <a href="/privacy.html" target="_blank" rel="noopener">privacy notice</a> for details and your rights.
        </p>
      </form>
      <div style="text-align:center"><button class="linkbtn" data-a="back">Back</button></div>
    </div>`);
  const form = el.querySelector('form')!;
  const err = el.querySelector<HTMLElement>('.err')!;
  const btn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const nameIn = form.querySelector<HTMLInputElement>('input[name=name]')!;
  const emailIn = form.querySelector<HTMLInputElement>('input[name=email]')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameIn.value.trim().replace(/\s+/g, ' ');
    const email = emailIn.value.trim();
    if (name.length < 1) {
      err.textContent = 'Please enter your name.';
      nameIn.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
      err.textContent = 'Please enter a valid email address.';
      emailIn.focus();
      return;
    }
    err.textContent = '';
    btn.disabled = true;
    btn.innerHTML = '<span><span class="spinner"></span> UNLOCKING…</span>';
    await o.onSubmit({
      name,
      email,
      marketing: form.querySelector<HTMLInputElement>('input[name=marketing]')!.checked,
      website: form.querySelector<HTMLInputElement>('input[name=website]')!.value,
    });
  });
  on(el, 'back', () => o.onBack());
  window.setTimeout(() => (nameIn.value ? emailIn : nameIn).focus({ preventScroll: true }), 50);
}

// --- solo setup --------------------------------------------------------------------

export function showSetup(o: { settings: Settings; onStart(s: Settings): void; onBack(): void }) {
  const s = { ...o.settings };
  const el = mount(`<div class="panel">
      <div class="row spread"><div class="eyebrow">Solo ruck · ${Math.round(MATCH_SECONDS / 60)}:00 round</div>${unitToggleHtml(s.unit)}</div>
      <h2>Pack your ruck</h2>
      <div class="section-title" style="margin-top:6px">Pack weight · heavier scores more, drains faster</div>
      <div class="weights"></div>
      <div class="weight-note"></div>
      <div class="section-title">Mode</div>
      <div class="modes">${modesHtml(s.mode)}</div>
      <div class="section-title">Callsign</div>
      <label class="field"><span class="sr-only">Callsign</span><input name="callsign" maxlength="14" autocomplete="nickname" value="${esc(s.name)}" placeholder="Your callsign" /></label>
      <div style="height:14px"></div>
      <button class="btn big block" data-a="go"><span>START RUCK</span></button>
      <div style="text-align:center;margin-top:6px"><button class="linkbtn" data-a="back">Back</button></div>
    </div>`);
  wirePack(
    el,
    () => ({ unit: s.unit, w: s.w }),
    (unit, w) => {
      s.unit = unit;
      s.w = w;
    },
  );
  el.querySelectorAll<HTMLElement>('.mode').forEach((b) =>
    b.addEventListener('click', () => {
      s.mode = b.dataset.m === 'rivals' ? 'rivals' : 'team';
      el.querySelectorAll<HTMLElement>('.mode').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
    }),
  );
  const nameIn = el.querySelector<HTMLInputElement>('input[name=callsign]')!;
  on(el, 'go', () => {
    s.name = nameIn.value.trim() || s.name || 'Rucker';
    o.onStart(s);
  });
  on(el, 'back', () => o.onBack());
}

// --- join with code --------------------------------------------------------------------

export function showJoin(o: { onJoin(code: string): void; onBack(): void }) {
  const el = mount(`<div class="panel">
      <div class="eyebrow">Multiplayer</div>
      <h2>Join a room</h2>
      <p class="muted small">Enter the 5-character code from your friend's screen, or just open the invite link they sent you.</p>
      <form class="stack" novalidate>
        <label class="field">Room code<input name="code" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase;letter-spacing:0.3em;font-size:26px;text-align:center" /></label>
        <div class="err" role="alert"></div>
        <button class="btn big block" type="submit"><span>JOIN</span></button>
      </form>
      <div style="text-align:center;margin-top:6px"><button class="linkbtn" data-a="back">Back</button></div>
    </div>`);
  const form = el.querySelector('form')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) {
      el.querySelector('.err')!.textContent = 'Room codes have 5 characters.';
      return;
    }
    o.onJoin(code);
  });
  on(el, 'back', () => o.onBack());
  window.setTimeout(() => input.focus({ preventScroll: true }), 50);
}

// --- connecting -----------------------------------------------------------------------

export function showConnecting(text: string, onCancel: () => void): (t: string) => void {
  const el = mount(`<div class="panel" style="text-align:center">
      <div class="spinner" style="width:34px;height:34px;border-width:4px"></div>
      <h3 style="margin-top:14px" class="conn-text">${esc(text)}</h3>
      <p class="muted small">Connecting browsers directly. This usually takes a few seconds.</p>
      <button class="linkbtn" data-a="cancel">Cancel</button>
    </div>`);
  on(el, 'cancel', () => onCancel());
  const t = el.querySelector<HTMLElement>('.conn-text')!;
  return (s: string) => {
    t.textContent = s;
  };
}

export function showMessage(o: { title: string; text: string; button: string; onOk(): void }) {
  const el = mount(`<div class="panel" style="text-align:center">
      <h2>${esc(o.title)}</h2>
      <p class="muted">${esc(o.text)}</p>
      <button class="btn block" data-a="ok"><span>${esc(o.button)}</span></button>
    </div>`);
  on(el, 'ok', () => o.onOk());
}

// --- lobby --------------------------------------------------------------------------------

export interface LobbyState {
  room: string;
  mode: Mode;
  bots: boolean;
  phase: Phase;
  players: LobbyPlayer[];
  timeLeft: number;
}

export interface LobbyHandlers {
  onPack(unit: Unit, w: number): void;
  onName(name: string): void;
  onReady(ready: boolean): void;
  onMode(mode: Mode): void;
  onBots(bots: boolean): void;
  onStart(): void;
  onLeave(): void;
}

export class LobbyScreen {
  private el: HTMLElement;
  private s: LobbyState | null = null;
  private myId = '';
  private unit: Unit;
  private w: number;
  private ready = false;
  readonly link: string;

  constructor(
    room: string,
    settings: Settings,
    private h: LobbyHandlers,
  ) {
    this.unit = settings.unit;
    this.w = settings.w;
    this.link = `${location.origin}/?room=${room}`;
    this.el = mount(`<div class="panel wide lobby">
        <div class="row spread" style="align-items:flex-start">
          <div>
            <div class="eyebrow">Room code</div>
            <div class="room-code">${esc(room)}</div>
          </div>
          <div class="stack" style="align-items:flex-end;gap:8px">
            <button class="btn small gold" data-a="share"><span>${ICON.share} INVITE FRIENDS</span></button>
            <button class="chip-btn" data-a="copy">Copy link</button>
          </div>
        </div>
        <p class="small muted" style="margin:8px 0 0">Send the link. Friends open it on any phone or computer and land right here. Up to 8 ruckers.</p>
        <div class="lobby-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:6px">
          <div>
            <div class="section-title">Ruckers</div>
            <ul class="plist"></ul>
            <div class="status-line phase-line" style="margin-top:8px"></div>
            <div class="host-cfg"></div>
          </div>
          <div>
            <div class="row spread"><div class="section-title">Your pack</div>${unitToggleHtml(this.unit)}</div>
            <div class="weights"></div>
            <div class="weight-note"></div>
            <div class="section-title">Callsign</div>
            <label class="field"><span class="sr-only">Callsign</span><input name="callsign" maxlength="14" autocomplete="nickname" value="${esc(settings.name)}" /></label>
          </div>
        </div>
        <div class="row" style="margin-top:16px">
          <button class="btn big grow main-btn" data-a="main"><span>READY</span></button>
        </div>
        <div style="text-align:center;margin-top:6px"><button class="linkbtn" data-a="leave">Leave room</button></div>
      </div>`);
    wirePack(
      this.el,
      () => ({ unit: this.unit, w: this.w }),
      (unit, w) => {
        this.unit = unit;
        this.w = w;
        this.h.onPack(unit, w);
      },
    );
    const nameIn = this.el.querySelector<HTMLInputElement>('input[name=callsign]')!;
    const sendName = () => {
      const v = nameIn.value.trim();
      if (v) this.h.onName(v);
    };
    nameIn.addEventListener('change', sendName);
    nameIn.addEventListener('blur', sendName);
    on(this.el, 'share', () => void this.share());
    on(this.el, 'copy', async () => toast((await copyText(this.link)) ? 'Invite link copied' : this.link));
    on(this.el, 'leave', () => this.h.onLeave());
    on(this.el, 'main', () => {
      if (!this.s) return;
      if (this.isHost) {
        if (this.s.phase === 'lobby' || this.s.phase === 'results') this.h.onStart();
      } else {
        this.ready = !this.ready;
        this.h.onReady(this.ready);
        this.render();
      }
    });
    if (window.matchMedia('(max-width: 760px)').matches) {
      (this.el.querySelector('.lobby-grid') as HTMLElement).style.gridTemplateColumns = '1fr';
    }
  }

  private async share() {
    const data = { title: 'Ruck Rush', text: `Join my Ruck Rush room ${this.s?.room ?? ''}: grab a pack, the trail is waiting.`, url: this.link };
    try {
      if (navigator.share) {
        await navigator.share(data);
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
    }
    toast((await copyText(this.link)) ? 'Invite link copied. Paste it to your friends.' : this.link);
  }

  get isHost(): boolean {
    return !!this.s?.players.find((p) => p.id === this.myId)?.host;
  }

  update(s: LobbyState, myId: string) {
    this.s = s;
    this.myId = myId;
    const me = s.players.find((p) => p.id === myId);
    if (me && me.ready !== this.ready && !this.isHost) this.ready = me.ready;
    this.render();
  }

  private render() {
    const s = this.s;
    if (!s) return;
    const list = this.el.querySelector<HTMLElement>('.plist')!;
    list.innerHTML = s.players
      .map((p, i) => {
        const color = s.mode === 'rivals' ? TEAM_COLORS[i % 2] : TEAM_COLORS[0];
        const tags = [
          p.host ? '<span class="tag host">HOST</span>' : '',
          p.waiting ? '<span class="tag">NEXT ROUND</span>' : p.ready || p.host ? '<span class="tag ready">READY</span>' : '<span class="tag">PACKING…</span>',
        ].join('');
        return `<li><span class="dot" style="background:${color}"></span><span>${esc(p.name)}${p.id === this.myId ? ' <span class="muted">(you)</span>' : ''}</span><span class="muted small">${packLabel(p.unit, p.w)}</span>${tags}</li>`;
      })
      .join('');
    const phase = this.el.querySelector<HTMLElement>('.phase-line')!;
    const host = this.isHost;
    if (s.phase === 'playing' || s.phase === 'countdown') {
      const left = Math.max(0, Math.round(s.timeLeft));
      phase.innerHTML = `<span class="spinner"></span> Round in progress (${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left). You'll join the next one.`;
    } else if (s.phase === 'results') {
      phase.textContent = host ? 'Round over. Start the next one when your crew is ready.' : 'Round over. Waiting for the host to start the next one.';
    } else {
      const humans = s.players.length;
      phase.textContent = host
        ? humans < 2
          ? 'Waiting for friends… share the link. Bots can fill empty spots.'
          : `${humans} ruckers in the room. Start when everyone has packed.`
        : 'Pick your pack and hit READY. The host starts the round.';
    }
    const cfg = this.el.querySelector<HTMLElement>('.host-cfg')!;
    if (host) {
      if (!cfg.dataset.built) {
        cfg.dataset.built = '1';
        cfg.innerHTML = `<div class="section-title">Mode (host)</div><div class="modes"></div>
          <div class="row" style="margin-top:8px"><button class="chip-btn bots-btn" aria-pressed="false"></button></div>`;
        cfg.querySelector('.modes')!.addEventListener('click', (e) => {
          const b = (e.target as HTMLElement).closest<HTMLElement>('.mode');
          if (b) this.h.onMode(b.dataset.m === 'rivals' ? 'rivals' : 'team');
        });
        cfg.querySelector('.bots-btn')!.addEventListener('click', () => this.h.onBots(!this.s?.bots));
      }
      cfg.querySelector('.modes')!.innerHTML = modesHtml(s.mode);
      const bb = cfg.querySelector<HTMLElement>('.bots-btn')!;
      bb.textContent = `Fill empty spots with bots: ${s.bots ? 'ON' : 'OFF'}`;
      bb.classList.toggle('on', s.bots);
      bb.setAttribute('aria-pressed', String(s.bots));
    } else {
      cfg.dataset.built = '';
      cfg.innerHTML = `<div class="section-title">Mode</div><div class="small"><b>${MODE_INFO[s.mode].name}</b> · <span class="muted">${MODE_INFO[s.mode].blurb}</span></div>`;
    }
    const main = this.el.querySelector<HTMLButtonElement>('.main-btn')!;
    const busy = s.phase === 'playing' || s.phase === 'countdown';
    if (host) {
      main.innerHTML = '<span>START RUCK</span>';
      main.classList.remove('secondary');
      main.disabled = busy;
    } else {
      main.innerHTML = this.ready ? '<span>READY ✓ (tap to unready)</span>' : '<span>I\'M READY</span>';
      main.classList.toggle('secondary', this.ready);
      main.disabled = busy;
    }
  }
}

// --- pause ----------------------------------------------------------------------------------

export interface PauseOpts {
  solo: boolean;
  role: 'solo' | 'host' | 'guest';
  settings: Settings;
  onResume(): void;
  onToggle(k: 'sfx' | 'music' | 'haptics'): void;
  onHowTo(): void;
  onLeave(): void;
}

export function showPause(o: PauseOpts) {
  const s = o.settings;
  const el = mount(`<div class="panel" style="text-align:center">
      <div class="eyebrow">${o.solo ? 'Paused' : 'Menu'}</div>
      <h2>${o.solo ? 'Catch your breath' : 'The trail keeps moving'}</h2>
      ${o.solo ? '' : '<p class="muted small">Multiplayer does not pause: your rucker stands still while this menu is open.</p>'}
      <div class="stack">
        <button class="btn big block" data-a="resume"><span>RESUME</span></button>
        <div class="title-row">
          <button class="chip-btn${s.sfx ? ' on' : ''}" data-a="sfx">Sound effects</button>
          <button class="chip-btn${s.music ? ' on' : ''}" data-a="music">Music</button>
          <button class="chip-btn${s.haptics ? ' on' : ''}" data-a="haptics">Vibration</button>
        </div>
        <button class="btn block secondary" data-a="howto"><span>HOW TO PLAY</span></button>
        <button class="btn block secondary" data-a="leave"><span>${o.role === 'host' ? 'END ROOM & LEAVE' : 'LEAVE MATCH'}</span></button>
        ${o.role === 'host' ? '<p class="tiny">You are hosting: leaving closes the room for everyone.</p>' : ''}
      </div>
    </div>`);
  on(el, 'resume', () => o.onResume());
  for (const k of ['sfx', 'music', 'haptics'] as const) {
    on(el, k, (b) => {
      o.onToggle(k);
      b.classList.toggle('on', o.settings[k]);
    });
  }
  on(el, 'howto', () => o.onHowTo());
  on(el, 'leave', () => o.onLeave());
}

// --- how to play ------------------------------------------------------------------------------

export function showHowTo(o: { touch: boolean; unit: Unit; onBack(): void }) {
  const u = scoreUnit(o.unit);
  const el = mount(`<div class="panel wide">
      <div class="eyebrow">How to play</div>
      <h2>Ruck the loop. Carry more.</h2>
      <div class="howto">
        <div><b>Score = weight × distance</b>Every step scores ${u === 'kg-km' ? 'kilogram-kilometres (kg-km)' : 'pound-miles (lb-mi)'}: pack weight times distance. 4-minute rounds.</div>
        <div><b>Pick your pack</b>10 / 20 / 30 / 45 lb (5 / 10 / 15 / 20 kg). Heavier scores more per mile but drains stamina faster.</div>
        <div><b>Pace &amp; stamina</b>A steady march (about 15 min/mile, 9:19 /km) is sustainable. The ruck shuffle is faster but burns, and a long one breaks your form: use it in bursts. Hit zero and you <i>bonk</i>: slow, and your streak is gone.</div>
        <div><b>Terrain</b>Sand, mud, water and hills slow you and cost energy. Sometimes the firm ground beside the trail is faster.</div>
        <div><b>Water &amp; electrolytes</b>Blue bottles restore stamina. Orange packs halve your drain for a while. Gold plates: double points for 10 s.</div>
        <div><b>Hotspots &amp; blisters</b>A hotspot warning means stop and tape it (hold FIX) within 8 s, or it becomes a blister: −25% speed until fixed. Wet feet blister faster.</div>
        <div><b>The flag</b>Your team's flag must never touch the ground. Carrier scores ×1.3. Pass it before you run dry; if it falls, catch it! If it lands: burpees for everyone.</div>
        <div><b>Buddy carry</b>Teammate bonked or struggling? Get close and CARRY: their body weight counts for your score, and they recover on your shoulders.</div>
        <div><b>Streak &amp; final push</b>Keep moving for streak multipliers (up to ×1.9). Cadre orders pop up mid-round, like a time hack: the next mile under 13:30. Last 30 s: everything scores ×2.</div>
        <div><b>Controls</b>${
          o.touch
            ? 'Left thumb: joystick. Push past the dashed ring and let go for MARCH LOCK (auto-march; drag the view to steer, tap the stick to stop). Right side: drag to look. Buttons: SHUFFLE, CARRY, PASS, FIX.'
            : 'WASD / arrows move · Shift ruck shuffle · R march lock · E buddy carry · Q pass flag · hold F (or Space) to tape feet · drag mouse to look · Esc menu.'
        }</div>
      </div>
      <p class="tiny" style="margin-top:12px">In real life, rucking is brisk walking with a weighted pack, around 15–20 minutes per mile. Don't run under load: when you need speed, shuffle in short bursts. Start light (around 10–20 lb / 5–10 kg), build up gradually and check with a professional if you have health concerns.</p>
      <button class="btn block" data-a="back"><span>GOT IT</span></button>
    </div>`);
  on(el, 'back', () => o.onBack());
}

// --- results -----------------------------------------------------------------------------------

export interface ResultsOpts {
  rows: ResultRow[];
  teams: TeamResult[];
  winner: number;
  mode: Mode;
  dur: number;
  myId: string;
  unit: Unit;
  role: 'solo' | 'host' | 'guest';
  prevBest: number;
  playUrl: string;
  onAgain(): void;
  onLobby(): void;
  onMenu(): void;
}

function lessonFor(r: ResultRow, unit: Unit, dur: number): string {
  const s = r.stats;
  if (s.blisters > 0)
    return '<b>Real-world lesson:</b> hotspots turn into blisters fast, especially with wet feet. On a real ruck, stop at the first hot spot, tape it, and change into dry socks after water crossings.';
  if (s.bonks > 0)
    return '<b>Real-world lesson:</b> bonking is real. Settle into a pace you can hold, walk the hills, and drink and eat before you feel empty.';
  if (dur > 0 && s.shuffleSeconds > dur * 0.4)
    return `<b>Real-world lesson:</b> you shuffled ${Math.round((100 * s.shuffleSeconds) / dur)}% of the round. Under load, keep the ruck shuffle to short bursts: quick, short steps with your feet low. Most of a ruck is a brisk march (about ${unit === 'kg' ? '9:20 /km' : '15 min/mile'}). Running with weight is what wrecks knees and ankles.`;
  if (r.w >= 3 && r.distU < WALK_SPEED * MATCH_SECONDS * 0.6)
    return `<b>Real-world lesson:</b> heavy packs pay only if you keep moving. In real life, build up gradually: many people start around ${unit === 'kg' ? '5–10 kg' : '10–20 lb'} and add weight over weeks, not days.`;
  if (s.water < 4)
    return '<b>Real-world lesson:</b> sip water regularly on longer rucks, before you feel thirsty. Electrolytes help in the heat.';
  if (s.flagSaves + s.carries > 0)
    return '<b>Real-world lesson:</b> rucking is a team sport. In group rucks, the whole team finishes together, and the strong carry extra for the ones who are struggling.';
  return `<b>Real-world lesson:</b> rucking is walking with weight. Strap your pack high and tight, keep a brisk pace (the Army standard is ${unit === 'kg' ? '9:20 /km' : '15:00 /mile'}; 15–20 min/mile is a good range), and build up weekly.`;
}

export class ResultsScreen {
  private el: HTMLElement;
  private me: ResultRow;
  private cardBlob: Blob | null = null;
  private cardUrl = '';
  private disposed = false;
  private o: ResultsOpts;

  constructor(o: ResultsOpts) {
    this.o = o;
    const me = o.rows.find((r) => r.id === o.myId) ?? o.rows[0];
    this.me = me;
    const unit = o.unit;
    const total = o.rows.length;
    const { tier, index, next } = tierFor(me.score);
    const myTeam = o.teams.find((t) => t.team === me.team);
    let headline: string;
    let teamLine: string;
    if (o.mode === 'rivals') {
      const won = o.winner === me.team;
      headline = o.winner < 0 ? 'DEAD HEAT' : won ? `${TEAM_NAMES[me.team]} TEAM WINS!` : `${TEAM_NAMES[o.winner]} TEAM WINS`;
      teamLine = `${TEAM_NAMES[me.team]} ${o.winner === me.team ? 'WON' : o.winner < 0 ? 'TIED' : 'LOST'}`;
    } else {
      headline = `${ordinal(me.place).toUpperCase()} OF ${total}`;
      teamLine = `SQUAD ${fmtInt(scoreIn(unit, myTeam?.score ?? me.score))} ${scoreUnit(unit).toUpperCase()}`;
    }
    const isBest = me.score > o.prevBest + 0.5 && o.prevBest > 0;
    const firstRound = o.prevBest <= 0;
    const s = me.stats;
    const bd = me.bd;
    const f = (v: number) => fmtInt(scoreIn(unit, v));
    const rowsHtml = o.rows
      .map(
        (r) =>
          `<tr class="${r.id === me.id ? 'me' : ''}"><td>${r.place}</td><td><span class="dot" style="background:${TEAM_COLORS[r.team]}"></span> ${esc(r.name)}${r.bot ? ' <span class="muted small">bot</span>' : ''}</td><td class="muted small">${packLabel(r.unit, r.w)}</td><td>${f(r.score)}</td></tr>`,
      )
      .join('');
    const teamsHtml =
      o.mode === 'rivals'
        ? `<div class="row" style="justify-content:center;gap:18px;margin:6px 0 2px">${o.teams
            .map((t) => `<div style="font-family:var(--cond);font-weight:900;font-style:italic;font-size:24px;color:${TEAM_COLORS[t.team]}">${TEAM_NAMES[t.team]} ${f(t.score)}</div>`)
            .join('<div class="muted">vs</div>')}</div>`
        : '';
    const againLabel = o.role === 'guest' ? 'BACK TO LOBBY' : o.role === 'host' ? 'NEXT ROUND' : 'RUCK AGAIN';
    this.el = mount(
      `<div class="results">
        <div class="panel res-main">
          <div class="res-place">${esc(headline)}</div>
          ${teamsHtml}
          <div class="res-score" aria-live="polite">0</div>
          <div class="res-unit">${scoreUnitLong(unit)}</div>
          <div class="tier"><span class="stars">${'★'.repeat(index + 1)}</span><b>${tier.name}</b><span>${esc(tier.blurb)}</span></div>
          <div class="res-next">${next ? `${f(next.min - me.score)} ${scoreUnit(unit)} to <b>${next.name}</b>` : 'Top rank. Legendary.'}</div>
          ${isBest ? '<div class="res-best">NEW PERSONAL BEST!</div>' : firstRound ? '<div class="res-best">FIRST RUCK LOGGED!</div>' : `<div class="res-next">Personal best: ${f(o.prevBest)} ${scoreUnit(unit)}</div>`}
          <div class="bd">
            <span>Pack × distance (${packLabel(me.unit, me.w)} × ${fmtDist(unit, me.distU)})</span><span>${f(bd.base)}</span>
            <span>Streak, flag, surge &amp; final-push bonus</span><span>+${f(bd.mult)}</span>
            <span>Checkpoints</span><span>+${f(bd.cp)}</span>
            <span>Smart feet, flag saves, cadre orders</span><span>+${f(bd.extra)}</span>
            ${bd.pen > 0 ? `<span>Flag-down penalties</span><span>−${f(bd.pen)}</span>` : ''}
            <span class="total">Total</span><span class="total">${f(me.score)} ${scoreUnit(unit)}</span>
          </div>
          <div class="stats-grid">
            <div class="stat"><b>${fmtDist(unit, me.distU)}</b><span>Distance</span></div>
            <div class="stat"><b>${fmtAvgPace(unit, me.distU, o.dur)}</b><span>Avg pace ${paceUnit(unit)}</span></div>
            <div class="stat"><b>${s.checkpoints}</b><span>Checkpoints</span></div>
            <div class="stat"><b>${s.water + s.electro}</b><span>Water + electro</span></div>
            <div class="stat"><b>${s.hotspotsFixed}/${s.hotspots}</b><span>Hotspots taped</span></div>
            <div class="stat"><b>${s.blisters}</b><span>Blisters</span></div>
            <div class="stat"><b>${s.flagSaves}</b><span>Flag saves</span></div>
            <div class="stat"><b>${s.carries}</b><span>Buddy carries</span></div>
            <div class="stat"><b>${s.bonks}</b><span>Bonks</span></div>
          </div>
          <div class="lesson">${lessonFor(me, unit, o.dur)}</div>
          <table class="res-table" style="margin-top:12px"><tbody>${rowsHtml}</tbody></table>
        </div>
        <div class="panel">
          <div class="eyebrow" style="text-align:center;margin-bottom:8px">Your result card</div>
          <img class="card-preview" alt="Result card: ${esc(me.name)}, ${f(me.score)} ${scoreUnit(unit)}, ${tier.name}" />
          <div class="share-row">
            <button class="btn small gold" data-a="share"><span>${ICON.share} SHARE</span></button>
            <button class="btn small secondary" data-a="download"><span>${ICON.download} SAVE IMAGE</span></button>
          </div>
          <button class="btn small secondary block" data-a="challenge" style="margin-top:8px"><span>${ICON.link} COPY CHALLENGE LINK</span></button>
          <div style="height:12px"></div>
          <button class="btn big block again-btn" data-a="again"><span>${againLabel}</span></button>
          <div class="row" style="justify-content:center;margin-top:4px">
            <button class="linkbtn" data-a="menu">${o.role === 'solo' ? 'Main menu' : 'Leave room'}</button>
          </div>
          <a class="cta" href="https://ruckingrevolution.org" target="_blank" rel="noopener">Ready for a real ruck? Learn how at RuckingRevolution.org →</a>
        </div>
      </div>`,
      'screen dim results-screen',
    );
    if (window.matchMedia('(max-width: 760px)').matches) (this.el.querySelector('.results') as HTMLElement).style.gridTemplateColumns = '1fr';
    on(this.el, 'again', () => (o.role === 'guest' ? o.onLobby() : o.onAgain()));
    on(this.el, 'menu', () => o.onMenu());
    on(this.el, 'share', () => void this.share());
    on(this.el, 'download', () => void this.download());
    on(this.el, 'challenge', async () => toast((await copyText(this.challengeUrl())) ? 'Challenge link copied. Dare your friends!' : this.challengeUrl()));
    this.countUp(scoreIn(unit, me.score), o.mode === 'rivals' ? o.winner === me.team : me.place === 1);
    void this.makeCard(teamLine, total);
  }

  private challengeUrl(): string {
    const me = this.me;
    const q = new URLSearchParams({ c: String(Math.round(scoreIn(this.o.unit, me.score))), u: this.o.unit, n: me.name, w: String(me.w) });
    return `${this.o.playUrl}/?${q.toString()}`;
  }

  private countUp(target: number, win: boolean) {
    const el = this.el.querySelector<HTMLElement>('.res-score')!;
    const tierEl = this.el.querySelector<HTMLElement>('.tier')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reduce ? 0 : 1600;
    const t0 = performance.now();
    let lastTick = 0;
    const step = () => {
      if (this.disposed) return;
      const k = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmtInt(target * e);
      if (k - lastTick > 0.06 && k < 1) {
        lastTick = k;
        sfx.tick(k);
      }
      if (k < 1) requestAnimationFrame(step);
      else {
        tierEl.classList.add('show');
        sfx.fanfare(win);
      }
    };
    requestAnimationFrame(step);
  }

  private async makeCard(teamLine: string, total: number) {
    try {
      const c = await renderCard({
        row: this.me,
        total,
        unit: this.o.unit,
        mode: this.o.role === 'solo' ? 'solo' : this.o.mode,
        teamLine,
        duration: this.o.dur,
        url: this.o.playUrl,
      });
      this.cardBlob = await canvasToBlob(c);
      if (this.disposed) return;
      if (this.cardBlob) {
        this.cardUrl = URL.createObjectURL(this.cardBlob);
        this.el.querySelector<HTMLImageElement>('.card-preview')!.src = this.cardUrl;
      }
    } catch (e) {
      console.warn('card render failed', e);
    }
  }

  private fileName() {
    return `ruck-rush-${Math.round(scoreIn(this.o.unit, this.me.score))}-${scoreUnit(this.o.unit)}.png`;
  }

  private shareText() {
    const t = tierFor(this.me.score).tier.name;
    return `I carried ${fmtInt(scoreIn(this.o.unit, this.me.score))} ${scoreUnit(this.o.unit)} in Ruck Rush (${t}). Think you can carry more?`;
  }

  private async share() {
    const url = this.challengeUrl();
    const text = this.shareText();
    try {
      if (this.cardBlob && navigator.canShare) {
        const file = new File([this.cardBlob], this.fileName(), { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Ruck Rush', text: `${text} ${url}` });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({ title: 'Ruck Rush', text, url });
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
    }
    await this.download();
    toast((await copyText(`${text} ${url}`)) ? 'Image saved and challenge text copied' : 'Image saved');
  }

  private async download() {
    if (!this.cardBlob) {
      toast('Card is still rendering…');
      return;
    }
    const a = document.createElement('a');
    a.href = this.cardUrl;
    a.download = this.fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /** Host moved everyone back to the lobby, or a new round started. */
  lobbyOpen(open: boolean) {
    if (this.o.role !== 'guest') return;
    const b = this.el.querySelector<HTMLElement>('.again-btn');
    if (b) b.innerHTML = `<span>${open ? 'LOBBY OPEN · PICK YOUR PACK' : 'BACK TO LOBBY'}</span>`;
  }

  dispose() {
    this.disposed = true;
    if (this.cardUrl) window.setTimeout(() => URL.revokeObjectURL(this.cardUrl), 5000);
  }
}
