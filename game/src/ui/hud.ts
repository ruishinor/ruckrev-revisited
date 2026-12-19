// In-match heads-up display (DOM overlay) and minimap.
import { TEAM_COLORS, type Unit } from '../shared/constants';
import { fmtClock, fmtInt, scoreIn, scoreUnit } from '../shared/format';
import type { CadreState } from '../shared/protocol';
import { Ter, type World } from '../shared/world';
import { ICON } from './icons';

export interface BoardRow {
  n: number;
  name: string;
  team: number;
  score: number;
  me: boolean;
}

export interface StatusInfo {
  hotT: number;
  hotspot: boolean;
  blister: boolean;
  electro: boolean;
  wet: boolean;
  fixing: boolean;
}

const $ = <T extends HTMLElement>(root: HTMLElement, sel: string) => root.querySelector(sel) as T;

export class Hud {
  readonly root: HTMLElement;
  private time: HTMLElement;
  private score: HTMLElement;
  private scoreNum: HTMLElement;
  private scoreUnitEl: HTMLElement;
  private chips: HTMLElement;
  private board: HTMLElement;
  private stamFill: HTMLElement;
  private stamGhost: HTMLElement;
  private stamVal: HTMLElement;
  private statusEl: HTMLElement;
  private stats: HTMLElement;
  private bannerEl: HTMLElement;
  private alertEl: HTMLElement;
  private cadreEl: HTMLElement;
  private feedEl: HTMLElement;
  private popups: HTMLElement;
  private vignette: HTMLElement;
  private speed: HTMLElement;
  private flashEl: HTMLElement;
  private countEl: HTMLElement;
  private tipEl: HTMLElement;
  private compassEl: HTMLElement;
  private compassArrow: HTMLElement;
  private compassLabel: HTMLElement;
  private keysEl: HTMLElement;
  private spectate: HTMLElement;
  readonly map: Minimap;
  muteBtn: HTMLButtonElement;
  pauseBtn: HTMLButtonElement;
  private shownScore = 0;
  private targetScore = 0;
  private lastChips = '';
  private lastStatus = '';
  private lastBoard = '';
  private lastStats = '';
  private lastTime = '';
  private ghostV = 1;
  private tipTimer = 0;
  unit: Unit = 'lb';

  constructor(world: World) {
    this.root = document.getElementById('hud')!;
    this.root.innerHTML = `
      <div class="hud-speed"></div>
      <div class="hud-vignette"></div>
      <div class="hud-flash"></div>
      <div class="hud-top">
        <div class="hud-board"></div>
        <div class="hud-center">
          <div class="hud-time">4:00</div>
          <div class="hud-score"><span class="num">0</span><small>lb-mi</small></div>
          <div class="hud-chips"></div>
        </div>
        <div class="hud-right">
          <canvas class="hud-map" width="264" height="264" aria-label="Course map"></canvas>
          <div class="hud-btns">
            <button class="mute" aria-label="Toggle sound">${ICON.sound}</button>
            <button class="pause" aria-label="Pause menu">${ICON.pause}</button>
          </div>
        </div>
      </div>
      <div class="hud-compass"><span class="arrow">${ICON.arrow}</span><span class="lbl"></span></div>
      <div class="hud-cadre hidden"></div>
      <div class="hud-banner"></div>
      <div class="hud-alert hidden"></div>
      <div class="hud-feed"></div>
      <div class="hud-bottom">
        <div class="hud-status"></div>
        <div class="hud-stamina"><div class="lbl"><span>STAMINA</span><span class="val">100</span></div><div class="bar"><div class="ghost"></div><div class="fill"></div></div></div>
        <div class="hud-stats"></div>
      </div>
      <div class="hud-tip hidden"></div>
      <div class="hud-keys hidden"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Shift</kbd> shuffle<br/><kbd>R</kbd> march lock · <kbd>E</kbd> buddy carry<br/><kbd>Q</kbd> pass flag · hold <kbd>F</kbd> tape feet<br/>drag mouse to look · <kbd>Esc</kbd> menu</div>
      <div class="hud-spectate hidden"></div>
      <div class="hud-count hidden"></div>
      <div class="hud-popups"></div>`;
    const r = this.root;
    this.time = $(r, '.hud-time');
    this.score = $(r, '.hud-score');
    this.scoreNum = $(r, '.hud-score .num');
    this.scoreUnitEl = $(r, '.hud-score small');
    this.chips = $(r, '.hud-chips');
    this.board = $(r, '.hud-board');
    this.stamFill = $(r, '.hud-stamina .fill');
    this.stamGhost = $(r, '.hud-stamina .ghost');
    this.stamVal = $(r, '.hud-stamina .val');
    this.statusEl = $(r, '.hud-status');
    this.stats = $(r, '.hud-stats');
    this.bannerEl = $(r, '.hud-banner');
    this.alertEl = $(r, '.hud-alert');
    this.cadreEl = $(r, '.hud-cadre');
    this.feedEl = $(r, '.hud-feed');
    this.popups = $(r, '.hud-popups');
    this.vignette = $(r, '.hud-vignette');
    this.speed = $(r, '.hud-speed');
    this.flashEl = $(r, '.hud-flash');
    this.countEl = $(r, '.hud-count');
    this.tipEl = $(r, '.hud-tip');
    this.compassEl = $(r, '.hud-compass');
    this.compassArrow = $(r, '.hud-compass .arrow');
    this.compassLabel = $(r, '.hud-compass .lbl');
    this.keysEl = $(r, '.hud-keys');
    this.spectate = $(r, '.hud-spectate');
    this.muteBtn = $(r, '.mute');
    this.pauseBtn = $(r, '.pause');
    this.map = new Minimap($(r, '.hud-map'), world);
  }

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
  }

  reset(unit: Unit, touch: boolean) {
    this.unit = unit;
    this.shownScore = this.targetScore = 0;
    this.scoreNum.textContent = '0';
    this.scoreUnitEl.textContent = scoreUnit(unit);
    this.lastChips = this.lastStatus = this.lastBoard = this.lastStats = this.lastTime = '';
    this.chips.innerHTML = '';
    this.feedEl.innerHTML = '';
    this.popups.innerHTML = '';
    this.alert(null);
    this.cadre(null, 0, false);
    this.tip(null);
    this.spectating(null);
    this.keysEl.classList.toggle('hidden', touch);
    this.keysEl.classList.remove('fade');
    this.time.classList.remove('final');
  }

  /** Keyboard hints fade away once the player has had time to learn them. */
  fadeKeys() {
    this.keysEl.classList.add('fade');
  }

  setMuted(m: boolean) {
    this.muteBtn.innerHTML = m ? ICON.mute : ICON.sound;
  }

  setTime(sec: number, final: boolean) {
    const t = fmtClock(sec);
    if (t !== this.lastTime) {
      this.lastTime = t;
      this.time.textContent = t;
    }
    this.time.classList.toggle('final', final);
  }

  setScore(lbMi: number) {
    this.targetScore = lbMi;
  }

  tick(dt: number) {
    const diff = this.targetScore - this.shownScore;
    if (Math.abs(diff) > 0.05) {
      this.shownScore += diff * Math.min(1, dt * (diff > 30 ? 6 : 10));
      const v = fmtInt(scoreIn(this.unit, this.shownScore));
      if (this.scoreNum.textContent !== v) this.scoreNum.textContent = v;
    }
    if (this.tipTimer > 0) {
      this.tipTimer -= dt;
      if (this.tipTimer <= 0) this.tip(null);
    }
  }

  bump() {
    this.score.classList.add('bump');
    window.setTimeout(() => this.score.classList.remove('bump'), 90);
  }

  setChips(list: { cls: string; text: string }[]) {
    const key = list.map((c) => c.cls + c.text).join('|');
    if (key === this.lastChips) return;
    this.lastChips = key;
    this.chips.innerHTML = list.map((c) => `<span class="chip ${c.cls}">${c.text}</span>`).join('');
  }

  setStamina(v: number) {
    const p = Math.max(0, Math.min(1, v / 100));
    this.stamFill.style.transform = `scaleX(${p})`;
    if (p > this.ghostV || p < this.ghostV - 0.002) {
      this.ghostV = p;
      this.stamGhost.style.transform = `scaleX(${p})`;
    }
    this.stamFill.classList.toggle('mid', p <= 0.5 && p > 0.22);
    this.stamFill.classList.toggle('low', p <= 0.22);
    const s = String(Math.round(v));
    if (this.stamVal.textContent !== s) this.stamVal.textContent = s;
    this.vignette.style.opacity = p < 0.22 ? String((0.22 - p) * 4) : '0';
  }

  setStatus(s: StatusInfo, extra: { cls: string; html: string }[]) {
    const items: string[] = [];
    if (s.hotspot) items.push(`<span class="status hot">${ICON.boot}HOTSPOT ${Math.ceil(s.hotT)}s · ${s.fixing ? 'TAPING…' : 'STOP & TAPE'}</span>`);
    if (s.blister) items.push(`<span class="status blis">${ICON.heat}BLISTER −25% · ${s.fixing ? 'TAPING…' : 'STOP & TAPE'}</span>`);
    if (s.electro) items.push(`<span class="status electro">${ICON.bolt}ELECTROLYTES</span>`);
    if (s.wet && !s.hotspot && !s.blister) items.push(`<span class="status wet">${ICON.drop}WET FEET</span>`);
    for (const e of extra) items.push(`<span class="status ${e.cls}">${e.html}</span>`);
    const html = items.join('');
    if (html !== this.lastStatus) {
      this.lastStatus = html;
      this.statusEl.innerHTML = html;
    }
  }

  setStats(text: string) {
    if (text !== this.lastStats) {
      this.lastStats = text;
      this.stats.textContent = text;
    }
  }

  setBoard(rows: BoardRow[], teams: { team: number; score: number }[] | null) {
    const sorted = [...rows].sort((a, b) => b.score - a.score);
    const meIdx = sorted.findIndex((r) => r.me);
    const show = sorted.slice(0, 4);
    if (meIdx >= 4) show.push(sorted[meIdx]);
    const u = this.unit;
    let html = '';
    if (teams && teams.length > 1) {
      html += `<div class="teams">${teams
        .map((t) => `<span style="color:${TEAM_COLORS[t.team]}">${t.team ? 'BLUE' : 'RED'} ${fmtInt(scoreIn(u, t.score))}</span>`)
        .join('')}</div>`;
    }
    html += show
      .map((r) => {
        const place = sorted.indexOf(r) + 1;
        return `<div class="r${r.me ? ' me' : ''}"><span class="n">${place}</span><span class="dot" style="background:${TEAM_COLORS[r.team]}"></span><span class="nm">${esc(r.name)}</span><span class="s">${fmtInt(scoreIn(u, r.score))}</span></div>`;
      })
      .join('');
    if (html !== this.lastBoard) {
      this.lastBoard = html;
      this.board.innerHTML = html;
    }
  }

  banner(title: string, sub = '', color = '#ffffff') {
    const el = this.bannerEl;
    el.classList.remove('show');
    void el.offsetWidth;
    el.style.color = color;
    el.innerHTML = `${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    el.classList.add('show');
  }

  popup(text: string, color: string, x: number, y: number) {
    if (this.popups.childElementCount > 10) this.popups.firstElementChild?.remove();
    const el = document.createElement('div');
    el.className = 'hud-pop';
    el.style.color = color;
    el.style.setProperty('--x', `${Math.round(x)}px`);
    el.style.setProperty('--y', `${Math.round(y)}px`);
    el.textContent = text;
    el.addEventListener('animationend', () => el.remove());
    this.popups.appendChild(el);
  }

  feed(text: string, color = '#ffffff') {
    // A repeat of the newest line bumps a count on it instead of stacking copies.
    const last = this.feedEl.lastElementChild as HTMLElement | null;
    if (last && last.dataset.text === text && last.style.opacity !== '0') {
      const n = Number(last.dataset.n || 1) + 1;
      last.dataset.n = String(n);
      last.textContent = `${text} ×${n}`;
      window.clearTimeout(Number(last.dataset.timer));
      last.dataset.timer = String(this.fadeLater(last));
      return;
    }
    const el = document.createElement('div');
    el.style.color = color;
    el.textContent = text;
    el.dataset.text = text;
    this.feedEl.appendChild(el);
    while (this.feedEl.childElementCount > 4) this.feedEl.firstElementChild?.remove();
    el.dataset.timer = String(this.fadeLater(el));
  }

  private fadeLater(el: HTMLElement) {
    return window.setTimeout(() => {
      el.style.opacity = '0';
      window.setTimeout(() => el.remove(), 500);
    }, 3800);
  }

  alert(text: string | null) {
    if (!text) {
      this.alertEl.classList.add('hidden');
      return;
    }
    this.alertEl.textContent = text;
    this.alertEl.classList.remove('hidden');
  }

  cadre(c: CadreState | null, left: number, done: boolean) {
    if (!c) {
      this.cadreEl.classList.add('hidden');
      return;
    }
    this.cadreEl.classList.remove('hidden');
    this.cadreEl.classList.toggle('done', done);
    const pct = Math.max(0, Math.min(100, (left / (c.dur || 25)) * 100));
    this.cadreEl.innerHTML = `${esc(done ? '✔ ORDER COMPLETE' : c.text)}<div class="bar"><i style="width:${pct}%"></i></div>`;
  }

  compass(angleRad: number, label: string, visible: boolean) {
    this.compassEl.style.display = visible ? '' : 'none';
    if (!visible) return;
    this.compassArrow.style.transform = `rotate(${angleRad}rad)`;
    if (this.compassLabel.textContent !== label) this.compassLabel.textContent = label;
  }

  speedLines(v: number) {
    this.speed.style.opacity = String(Math.max(0, Math.min(1, v)));
  }

  flash() {
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('go');
  }

  countdown(text: string | null, tip = '') {
    if (text === null) {
      this.countEl.classList.add('hidden');
      return;
    }
    this.countEl.classList.remove('hidden');
    this.countEl.innerHTML = `<div class="num">${esc(text)}</div>${tip ? `<div class="tipline">${tip}</div>` : ''}`;
  }

  tip(html: string | null, seconds = 6) {
    if (!html) {
      this.tipEl.classList.add('hidden');
      this.tipTimer = 0;
      return;
    }
    this.tipEl.innerHTML = html;
    this.tipEl.classList.remove('hidden');
    this.tipTimer = seconds;
  }

  spectating(text: string | null) {
    this.spectate.classList.toggle('hidden', !text);
    if (text) this.spectate.textContent = text;
  }
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// ---------------------------------------------------------------------------

export interface MapDot {
  x: number;
  z: number;
  color: string;
  me?: boolean;
  heading?: number;
  size?: number;
  flag?: boolean;
}

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement;
  private scale: number;
  constructor(
    private canvas: HTMLCanvasElement,
    private world: World,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const S = canvas.width;
    this.scale = S / (world.half * 2);
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = S;
    const b = this.base.getContext('2d')!;
    const img = b.createImageData(S, S);
    const pal: Record<number, [number, number, number]> = {
      [Ter.TRAIL]: [150, 118, 82],
      [Ter.GRASS]: [62, 98, 52],
      [Ter.SAND]: [212, 190, 130],
      [Ter.MUD]: [86, 64, 44],
      [Ter.WATER]: [66, 140, 190],
      [Ter.ROCK]: [120, 120, 116],
      [Ter.DEEP]: [40, 98, 150],
    };
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const wx = x / this.scale - world.half;
        const wz = y / this.scale - world.half;
        const t = world.typeAt(wx, wz);
        const h = world.heightAt(wx, wz);
        const c = pal[t] ?? pal[Ter.GRASS];
        const shade = t === Ter.GRASS || t === Ter.ROCK ? 0.85 + Math.min(0.45, h / 50) : 1;
        const i = (y * S + x) * 4;
        img.data[i] = c[0] * shade;
        img.data[i + 1] = c[1] * shade;
        img.data[i + 2] = c[2] * shade;
        img.data[i + 3] = 235;
      }
    }
    b.putImageData(img, 0, 0);
    b.strokeStyle = 'rgba(255,230,190,0.95)';
    b.lineWidth = 3;
    b.beginPath();
    const T = world.trail;
    for (let s = 0; s <= T.length; s += 4) {
      const [x, z] = T.point(s);
      const px = (x + world.half) * this.scale;
      const pz = (z + world.half) * this.scale;
      if (s === 0) b.moveTo(px, pz);
      else b.lineTo(px, pz);
    }
    b.closePath();
    b.stroke();
  }

  draw(dots: MapDot[], pickups: { x: number; z: number; color: string }[], nextCp: number) {
    const c = this.ctx;
    const W = this.world;
    const k = this.scale;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.base, 0, 0);
    for (const p of pickups) {
      c.fillStyle = p.color;
      c.fillRect((p.x + W.half) * k - 2.5, (p.z + W.half) * k - 2.5, 5, 5);
    }
    W.checkpoints.forEach((cp, i) => {
      const x = (cp.x + W.half) * k;
      const y = (cp.z + W.half) * k;
      c.beginPath();
      c.arc(x, y, i === nextCp ? 9 : 5, 0, Math.PI * 2);
      c.fillStyle = i === nextCp ? '#ffd24a' : 'rgba(255,255,255,0.7)';
      c.fill();
      c.strokeStyle = '#000';
      c.lineWidth = 2;
      c.stroke();
    });
    for (const d of dots) {
      const x = (d.x + W.half) * k;
      const y = (d.z + W.half) * k;
      if (d.flag) {
        c.fillStyle = d.color;
        c.strokeStyle = '#fff';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y - 16);
        c.stroke();
        c.fillRect(x, y - 16, 11, 8);
        continue;
      }
      if (d.me) {
        c.save();
        c.translate(x, y);
        c.rotate(-(d.heading ?? 0) + Math.PI);
        c.beginPath();
        c.moveTo(0, -11);
        c.lineTo(8, 9);
        c.lineTo(0, 5);
        c.lineTo(-8, 9);
        c.closePath();
        c.fillStyle = '#ffffff';
        c.fill();
        c.strokeStyle = '#000';
        c.lineWidth = 2;
        c.stroke();
        c.restore();
      } else {
        c.beginPath();
        c.arc(x, y, d.size ?? 6, 0, Math.PI * 2);
        c.fillStyle = d.color;
        c.fill();
        c.strokeStyle = 'rgba(0,0,0,0.7)';
        c.lineWidth = 2;
        c.stroke();
      }
    }
  }
}
