// Game-facing sound. A thin layer over the shared library (library.ts): the soundboard
// plays the same recipes, so what gets reviewed there is what plays here. All sound is
// synthesized with WebAudio; nothing is downloaded.

import { AudioEngine } from './engine';
import { footstep, LAYER, outdoorsFrom, SOUND, tickOnce, type Layer, type Params } from './library';
import type { Surroundings } from './scene';

const SFX_GAIN = 1;
const AMB_GAIN = 0.9;
const MUSIC_GAIN = 0.22;

/** What the match tells the sound every frame. */
export interface SoundState {
  /** 0..1 how hard the body is working (pace, hills, load) */
  effort: number;
  /** 0..1 how spent the tank is */
  fatigue: number;
  /** 0..1 speed while carrying the flag, or -1 when not carrying it */
  flagSpeed: number;
  /** 0..1 the crowd cheering for you as you pass */
  cheer: number;
}

class Sfx {
  private ctx: AudioContext | null = null;
  private E: AudioEngine | null = null;
  sfxOn = true;
  musicOn = true;
  private layers = new Map<string, Layer>();
  private wantMusic = false;
  private intensity = 0;
  private foot: 0 | 1 = 0;
  private lastStep = 0;
  private lastTick = 0;
  private heartOn = false;

  /** Must be called from a user gesture (mobile autoplay rules). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.E = new AudioEngine(this.ctx);
    this.applyGains();
    this.E.warm();
    this.ensure('outdoors', outdoorsFrom(0.4));
    if (this.wantMusic) this.ensureMusic();
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private applyGains() {
    const E = this.E;
    if (!E) return;
    const now = E.now;
    E.sfx.gain.setTargetAtTime(this.sfxOn ? SFX_GAIN : 0, now, 0.05);
    E.amb.gain.setTargetAtTime(this.sfxOn ? AMB_GAIN : 0, now, 0.05);
    E.music.gain.setTargetAtTime(this.musicOn ? MUSIC_GAIN : 0, now, 0.05);
  }

  setSfx(on: boolean) {
    this.sfxOn = on;
    this.applyGains();
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    this.applyGains();
    if (on && this.wantMusic) this.ensureMusic();
    if (!on) this.drop('music');
  }

  /** Plays a catalogue sound now. */
  private play(id: string, p: Params = {}) {
    const E = this.E;
    if (!E || !this.sfxOn) return;
    SOUND[id]?.play(E, E.now + 0.005, p);
  }

  /** Starts a layer if it is not running (and its textures are ready); returns it. */
  private ensure(id: string, p: Params): Layer | null {
    const E = this.E;
    if (!E) return null;
    let l = this.layers.get(id);
    if (!l) {
      const def = LAYER[id];
      if (def.needs && !def.needs.every((n) => E.has(n))) return null;
      l = def.start(E, p);
      this.layers.set(id, l);
    }
    l.set(p);
    return l;
  }

  private drop(id: string) {
    const l = this.layers.get(id);
    if (l) {
      l.stop();
      this.layers.delete(id);
    }
  }

  private ensureMusic() {
    if (this.musicOn) this.ensure('music', { intensity: this.intensity });
  }

  /** Every frame: keeps the layers scheduled. */
  update() {
    for (const l of this.layers.values()) l.update();
  }

  /** Every frame: the ambience around the listener (the player in a match, the camera on the title screen). */
  surroundings(s: Surroundings, wind = 0.5) {
    if (!this.E) return;
    this.ensure('outdoors', outdoorsFrom(s.trees, wind));
    if (s.stream > 0.01 || s.lake > 0.01) this.ensure('waterside', { stream: s.stream, lake: s.lake });
    else this.layers.get('waterside')?.set({ stream: 0, lake: 0 });
    if (s.crowd > 0.01) this.ensure('crowd', { near: s.crowd });
    else this.layers.get('crowd')?.set({ near: 0, excite: 0 });
  }

  /** Every frame in a match: breathing, the flag on your back, the crowd cheering you on. */
  body(s: SoundState) {
    if (!this.E) return;
    this.ensure('breathing', { effort: s.effort, fatigue: s.fatigue });
    if (s.flagSpeed >= 0) this.ensure('flag-cloth', { speed: s.flagSpeed });
    else this.drop('flag-cloth');
    this.layers.get('crowd')?.set({ excite: s.cheer });
  }

  /** The match is over or abandoned: stop everything that belongs to it. */
  endMatch() {
    for (const id of ['breathing', 'flag-cloth', 'heartbeat']) this.drop(id);
    this.heartOn = false;
    this.stopMusic();
  }

  // --- game sounds -----------------------------------------------------------

  /** One foot strike. speed is 0..1 of the fastest ruck shuffle; pack in pounds (with any buddy carried). */
  step(surface: number, sprint: boolean, pack = 20, speed = 0.6) {
    const E = this.E;
    if (!E || !this.sfxOn) return;
    const t = performance.now();
    if (t - this.lastStep < 120) return;
    this.lastStep = t;
    this.foot = this.foot ? 0 : 1;
    footstep(E, E.now + 0.003, { surface, speed, sprint, pack, foot: this.foot });
  }

  pickup(kind: string, streak: number) {
    this.play(kind === 'w' ? 'water' : kind === 'e' ? 'electro' : 'plate', { streak });
  }

  checkpoint() {
    this.play('checkpoint');
  }

  lap() {
    this.play('lap');
  }

  streak(level: number) {
    this.play('streak', { level });
  }

  hotspot() {
    this.play('hotspot');
  }

  fixed() {
    this.play('tape');
  }

  blister() {
    this.play('blister');
  }

  bonk() {
    this.play('bonk');
  }

  burpee() {
    this.play('burpee');
  }

  flagFall() {
    this.play('flag-fall');
  }

  flagSave() {
    this.play('flag-save');
  }

  flagDown() {
    this.play('flag-down');
  }

  flagPass() {
    this.play('flag-pass');
  }

  carry() {
    this.play('lift');
  }

  countdown(n: number) {
    this.play(n > 0 ? 'countdown' : 'go', { n });
  }

  cadre() {
    this.play('cadre');
  }

  cadreDone() {
    this.play('checkpoint');
  }

  finalPush() {
    this.play('final');
  }

  timeUp() {
    this.play('time');
  }

  overtake() {
    this.play('overtake');
  }

  click() {
    this.play('click');
  }

  /** The results counter; k is how far the count has got (0..1). */
  tick(k = 0) {
    const E = this.E;
    if (!E || !this.sfxOn) return;
    const t = performance.now();
    if (t - this.lastTick < 60) return;
    this.lastTick = t;
    tickOnce(E, E.now + 0.003, k);
  }

  /** Your pulse when the tank is low (low: 0..1, 0 = fine). */
  heartbeat(_dt: number, low: number) {
    if (low > 0) {
      this.heartOn = true;
      this.ensure('heartbeat', { strength: low });
    } else if (this.heartOn) {
      this.heartOn = false;
      this.drop('heartbeat');
    }
  }

  fanfare(win: boolean) {
    this.play(win ? 'win' : 'lose');
  }

  // --- music -------------------------------------------------------------------

  startMusic() {
    this.wantMusic = true;
    this.ensureMusic();
  }

  stopMusic() {
    this.wantMusic = false;
    this.drop('music');
  }

  setIntensity(v: number) {
    this.intensity = v;
    this.layers.get('music')?.set({ intensity: v });
  }
}

export const sfx = new Sfx();

export function haptic(pattern: number | number[]) {
  try {
    if (localStorage.getItem('rr_haptics') === '0') return;
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
