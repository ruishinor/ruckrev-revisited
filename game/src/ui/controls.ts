// Keyboard + touch input. Produces a camera-relative move vector and actions.
import { haptic, sfx } from '../audio/sfx';
import { ICON } from './icons';

export interface ActionContext {
  canCarry: boolean;
  carrying: boolean;
  carried: boolean;
  hasFlag: boolean;
  canPass: boolean;
  needsFix: boolean;
  urgentFix: boolean;
  fixProgress: number;
}

const JOY_R = 56;
const LOCK_R = JOY_R * 1.75;

export class Controls {
  /** Camera-relative input: x = right, y = forward. Length 0..1. */
  moveX = 0;
  moveY = 0;
  sprintHeld = false;
  runLock = false;
  fixHeld = false;
  touchMode = false;
  enabled = false;
  onCarry: () => void = () => undefined;
  onPass: () => void = () => undefined;
  onPause: () => void = () => undefined;
  onCamera: (dx: number, dy: number) => void = () => undefined;
  onRunLock: (on: boolean) => void = () => undefined;

  private keys = new Set<string>();
  private root: HTMLElement;
  private joy: HTMLElement;
  private knob: HTMLElement;
  private joyHint: HTMLElement;
  private btn: Record<'sprint' | 'carry' | 'pass' | 'fix', HTMLElement>;
  private joyId: number | null = null;
  private joyCx = 0;
  private joyCy = 0;
  private joyX = 0;
  private joyY = 0;
  private armedT = 0;
  private camId: number | null = null;
  private camLast = { x: 0, y: 0 };
  private sprintBtnHeld = false;
  private fixBtnHeld = false;
  private mouseDrag = false;
  private mouseLast = { x: 0, y: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    this.root = document.getElementById('touch')!;
    this.root.innerHTML = `
      <div class="joy-zone" data-z="joy"></div>
      <div class="cam-zone" data-z="cam"></div>
      <div class="joy-hint">MOVE<br/>push past ring<br/>= MARCH LOCK</div>
      <div class="joy"><div class="lockring"></div><div class="knob">${ICON.lock}</div></div>
      <div class="tbtns">
        <button class="tbtn sprint" data-b="sprint" aria-label="Ruck shuffle">${ICON.run}<span>SHUFFLE</span></button>
        <button class="tbtn carry off" data-b="carry" aria-label="Buddy carry">${ICON.carry}<span>CARRY</span></button>
        <button class="tbtn pass hidden" data-b="pass" aria-label="Pass flag">${ICON.flag}<span>PASS</span></button>
        <button class="tbtn fix hidden" data-b="fix" aria-label="Tape feet">${ICON.tape}<span>TAPE</span><i class="ring"></i></button>
      </div>`;
    this.joy = this.root.querySelector('.joy')!;
    this.knob = this.root.querySelector('.knob')!;
    this.joyHint = this.root.querySelector('.joy-hint')!;
    this.btn = {
      sprint: this.root.querySelector('[data-b=sprint]')!,
      carry: this.root.querySelector('[data-b=carry]')!,
      pass: this.root.querySelector('[data-b=pass]')!,
      fix: this.root.querySelector('[data-b=fix]')!,
    };
    this.touchMode = !!window.matchMedia?.('(pointer: coarse)').matches;
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.sprintHeld = false;
      this.fixHeld = false;
    });
    const zones = this.root.querySelectorAll<HTMLElement>('[data-z]');
    zones.forEach((z) => {
      z.addEventListener('pointerdown', (e) => this.zoneDown(e, z.dataset.z!));
    });
    window.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', (e) => this.pointerUp(e));
    for (const [name, el] of Object.entries(this.btn)) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.touchMode = true;
        el.classList.add('down');
        haptic(8);
        if (name === 'sprint') {
          this.sprintBtnHeld = true;
          if (this.runLock) this.setRunLock(false);
        } else if (name === 'fix') this.fixBtnHeld = true;
        else if (name === 'carry') this.onCarry();
        else if (name === 'pass') this.onPass();
      });
      const up = () => {
        el.classList.remove('down');
        if (name === 'sprint') this.sprintBtnHeld = false;
        if (name === 'fix') this.fixBtnHeld = false;
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // Desktop: drag with the mouse to orbit the camera.
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || !this.enabled) return;
      this.mouseDrag = true;
      this.mouseLast = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse') this.mouseDrag = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.mouseDrag || e.pointerType !== 'mouse') return;
      this.onCamera(e.clientX - this.mouseLast.x, e.clientY - this.mouseLast.y);
      this.mouseLast = { x: e.clientX, y: e.clientY };
    });
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.root.classList.toggle('on', on && this.touchMode);
    this.root.style.display = on && this.touchMode ? '' : 'none';
    if (!on) this.reset();
  }

  reset() {
    this.keys.clear();
    this.joyId = null;
    this.camId = null;
    this.joyX = this.joyY = 0;
    this.sprintBtnHeld = false;
    this.fixBtnHeld = false;
    this.setRunLock(false);
    this.joy.classList.remove('on', 'armed', 'locked');
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const k = e.key.toLowerCase();
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (!this.enabled) return;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (down && e.repeat) return;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    if (down) {
      if (this.touchMode && !e.repeat) {
        this.touchMode = false;
        this.setEnabled(this.enabled);
      }
      if (k === 'e') this.onCarry();
      if (k === 'q') this.onPass();
      if (k === 'r') this.setRunLock(!this.runLock);
      if (k === 'escape' || k === 'p') this.onPause();
      if ((k === 's' || k === 'arrowdown') && this.runLock) this.setRunLock(false);
    }
  }

  setRunLock(on: boolean) {
    if (this.runLock === on) return;
    this.runLock = on;
    this.joy.classList.toggle('locked', on);
    if (on) {
      haptic([10, 40, 20]);
      sfx.click();
      this.joy.classList.add('on');
      this.knob.style.transform = `translate(0px, ${-JOY_R}px)`;
    } else if (this.joyId === null) {
      this.joy.classList.remove('on');
    }
    this.onRunLock(on);
  }

  private zoneDown(e: PointerEvent, zone: string) {
    if (!this.enabled) return;
    this.touchMode = true;
    this.root.classList.add('on');
    if (zone === 'joy' && this.joyId === null) {
      e.preventDefault();
      if (this.runLock) this.setRunLock(false);
      this.joyId = e.pointerId;
      this.joyCx = e.clientX;
      this.joyCy = e.clientY;
      this.joyX = this.joyY = 0;
      this.armedT = 0;
      this.joy.style.left = `${e.clientX}px`;
      this.joy.style.top = `${e.clientY}px`;
      this.joy.classList.add('on');
      this.joy.classList.remove('armed', 'locked');
      this.knob.style.transform = 'translate(0px,0px)';
      this.joyHint.style.display = 'none';
    } else if (zone === 'cam' && this.camId === null) {
      e.preventDefault();
      this.camId = e.pointerId;
      this.camLast = { x: e.clientX, y: e.clientY };
    }
  }

  private pointerMove(e: PointerEvent) {
    if (e.pointerId === this.joyId) {
      const dx = e.clientX - this.joyCx;
      const dy = e.clientY - this.joyCy;
      const d = Math.hypot(dx, dy);
      const k = d > JOY_R ? JOY_R / d : 1;
      this.joyX = (dx * k) / JOY_R;
      this.joyY = (-dy * k) / JOY_R;
      this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      const armed = d > LOCK_R;
      if (armed !== this.joy.classList.contains('armed')) {
        this.joy.classList.toggle('armed', armed);
        if (armed) haptic(12);
      }
    } else if (e.pointerId === this.camId) {
      this.onCamera((e.clientX - this.camLast.x) * 1.3, (e.clientY - this.camLast.y) * 1.3);
      this.camLast = { x: e.clientX, y: e.clientY };
    }
  }

  private pointerUp(e: PointerEvent) {
    if (e.pointerId === this.joyId) {
      this.joyId = null;
      const armed = this.joy.classList.contains('armed');
      this.joy.classList.remove('armed');
      if (armed) {
        this.setRunLock(true);
      } else {
        this.joy.classList.remove('on');
      }
      this.joyX = this.joyY = 0;
    } else if (e.pointerId === this.camId) {
      this.camId = null;
    }
  }

  /** Update derived input each frame. */
  update() {
    let x = 0;
    let y = 0;
    const k = this.keys;
    if (k.has('w') || k.has('arrowup') || k.has('z')) y += 1;
    if (k.has('s') || k.has('arrowdown')) y -= 1;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    if (this.joyId !== null) {
      x += this.joyX;
      y += this.joyY;
    }
    if (this.runLock && this.joyId === null) {
      // auto-march forward; steer with A/D or camera swipe
      y = Math.max(y, 1);
    }
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    this.moveX = x;
    this.moveY = y;
    // march lock holds a steady march; the shuffle is always a deliberate, held burst
    this.sprintHeld = k.has('shift') || this.sprintBtnHeld;
    this.fixHeld = k.has('f') || k.has(' ') || this.fixBtnHeld;
  }

  setContext(c: ActionContext) {
    const b = this.btn;
    b.carry.classList.toggle('off', !(c.canCarry || c.carrying || c.carried));
    b.carry.classList.toggle('ready', c.canCarry && !c.carrying);
    const label = c.carried ? 'HOP OFF' : c.carrying ? 'DROP' : 'CARRY';
    const span = b.carry.querySelector('span')!;
    if (span.textContent !== label) span.textContent = label;
    b.pass.classList.toggle('hidden', !c.hasFlag);
    b.pass.classList.toggle('ready', c.canPass);
    b.pass.classList.toggle('off', !c.canPass);
    b.fix.classList.toggle('hidden', !c.needsFix);
    b.fix.classList.toggle('urgent', c.urgentFix);
    (b.fix.querySelector('.ring') as HTMLElement).style.setProperty('--p', `${Math.round(c.fixProgress * 100)}%`);
  }
}
