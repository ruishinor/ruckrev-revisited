// All sound is synthesized with WebAudio: no audio downloads.

type Wave = OscillatorType;

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  sfxOn = true;
  musicOn = true;
  private musicTimer = 0;
  private nextBeat = 0;
  private beat = 0;
  private intensity = 0;
  private playing = false;
  private lastStep = 0;
  private heartT = 0;

  /** Must be called from a user gesture (mobile autoplay rules). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.sfxOn ? 0.9 : 0;
    this.sfxBus.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.32 : 0;
    this.musicBus.connect(this.master);
    const len = this.ctx.sampleRate * 1;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  setSfx(on: boolean) {
    this.sfxOn = on;
    if (this.sfxBus) this.sfxBus.gain.value = on ? 0.9 : 0;
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.value = on ? 0.32 : 0;
  }

  private get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(freq: number, dur: number, type: Wave = 'sine', vol = 0.3, at = 0, slideTo?: number, bus?: GainNode | null) {
    const ctx = this.ctx;
    const out = bus ?? this.sfxBus;
    if (!ctx || !out) return;
    const t = this.now + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, freq: number, q: number, vol: number, at = 0, type: BiquadFilterType = 'bandpass', bus?: GainNode | null) {
    const ctx = this.ctx;
    const out = bus ?? this.sfxBus;
    if (!ctx || !out || !this.noiseBuf) return;
    const t = this.now + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // --- game sounds -----------------------------------------------------------

  step(surface: number, sprint: boolean) {
    const t = performance.now();
    if (t - this.lastStep < 120) return;
    this.lastStep = t;
    const v = sprint ? 0.16 : 0.1;
    switch (surface) {
      case 2: // sand
        this.noise(0.13, 900, 0.7, v * 0.9);
        break;
      case 3: // mud
        this.noise(0.12, 380, 1.4, v * 1.3);
        this.tone(140, 0.09, 'sine', v * 0.5, 0, 70);
        break;
      case 4: // water
        this.noise(0.16, 2200, 0.8, v * 1.2, 0, 'highpass');
        break;
      default:
        this.noise(0.07, 1400, 1.1, v);
        this.tone(90, 0.05, 'sine', v * 0.4);
    }
  }

  pickup(kind: string, streak: number) {
    const base = 660 * Math.pow(2, Math.min(streak, 6) / 12);
    if (kind === 'w') {
      this.tone(base, 0.12, 'sine', 0.28);
      this.tone(base * 1.5, 0.18, 'sine', 0.24, 0.06);
      this.noise(0.12, 3000, 2, 0.05, 0, 'highpass');
    } else if (kind === 'e') {
      this.tone(base * 0.75, 0.1, 'triangle', 0.25);
      this.tone(base, 0.1, 'triangle', 0.25, 0.06);
      this.tone(base * 1.5, 0.22, 'triangle', 0.25, 0.12);
    } else {
      [0, 4, 7, 12, 16].forEach((st, i) => this.tone(523 * Math.pow(2, st / 12), 0.35, 'square', 0.09, i * 0.05));
      this.noise(0.5, 6000, 1, 0.06, 0.05, 'highpass');
    }
  }

  checkpoint() {
    [0, 4, 7].forEach((st, i) => this.tone(587 * Math.pow(2, st / 12), 0.28, 'triangle', 0.24, i * 0.07));
    this.tone(1175, 0.5, 'sine', 0.12, 0.21);
  }

  lap() {
    [0, 4, 7, 12, 7, 12, 16].forEach((st, i) => this.tone(392 * Math.pow(2, st / 12), 0.26, 'sawtooth', 0.1, i * 0.09));
    this.noise(0.8, 5000, 0.6, 0.08, 0.1, 'highpass');
  }

  streak(level: number) {
    const f = 300 + level * 90;
    this.tone(f, 0.35, 'sawtooth', 0.09, 0, f * 2.2);
    this.tone(f * 1.5, 0.3, 'sine', 0.1, 0.12, f * 3);
  }

  hotspot() {
    this.tone(880, 0.12, 'square', 0.11);
    this.tone(660, 0.16, 'square', 0.11, 0.15);
  }

  fixed() {
    this.tone(523, 0.08, 'sine', 0.2);
    this.tone(784, 0.2, 'sine', 0.2, 0.08);
  }

  blister() {
    this.tone(180, 0.35, 'sawtooth', 0.12, 0, 90);
    this.noise(0.2, 200, 1, 0.12);
  }

  bonk() {
    this.tone(400, 0.7, 'sine', 0.22, 0, 80);
    this.tone(200, 0.7, 'triangle', 0.15, 0.05, 50);
  }

  flagFall() {
    for (let i = 0; i < 4; i++) this.tone(i % 2 ? 740 : 988, 0.14, 'square', 0.12, i * 0.15);
  }

  flagSave() {
    [0, 4, 7, 12].forEach((st, i) => this.tone(523 * Math.pow(2, st / 12), 0.3, 'sawtooth', 0.11, i * 0.06));
    this.tone(1046, 0.6, 'triangle', 0.15, 0.25);
  }

  flagDown() {
    [0, -1, -2, -4].forEach((st, i) => this.tone(220 * Math.pow(2, st / 12), i === 3 ? 0.7 : 0.25, 'sawtooth', 0.14, i * 0.26));
  }

  carry() {
    this.tone(220, 0.25, 'sawtooth', 0.12, 0, 330);
    this.noise(0.2, 500, 1, 0.1);
  }

  countdown(n: number) {
    if (n > 0) this.tone(660, 0.15, 'square', 0.15);
    else {
      this.tone(988, 0.5, 'square', 0.14);
      this.tone(1318, 0.5, 'sawtooth', 0.08);
    }
  }

  finalPush() {
    this.tone(196, 0.6, 'sawtooth', 0.14, 0, 392);
    this.tone(294, 0.6, 'sawtooth', 0.1, 0.1, 588);
    for (let i = 0; i < 8; i++) this.noise(0.05, 200, 1, 0.2, i * 0.07, 'lowpass');
  }

  overtake() {
    this.tone(784, 0.1, 'triangle', 0.18);
    this.tone(1046, 0.16, 'triangle', 0.18, 0.07);
  }

  click() {
    this.tone(1200, 0.04, 'square', 0.06);
  }

  tick() {
    this.tone(1500, 0.03, 'square', 0.035);
  }

  heartbeat(dt: number, low: number) {
    if (low <= 0) {
      this.heartT = 0;
      return;
    }
    this.heartT -= dt;
    if (this.heartT <= 0) {
      this.heartT = 0.9 - low * 0.35;
      this.tone(60, 0.13, 'sine', 0.35 * low);
      this.tone(52, 0.15, 'sine', 0.3 * low, 0.16);
    }
  }

  fanfare(win: boolean) {
    const seq = win ? [0, 4, 7, 12, 16, 19, 24] : [0, 3, 7, 12];
    seq.forEach((st, i) => this.tone(330 * Math.pow(2, st / 12), 0.35, 'sawtooth', 0.09, i * 0.11));
  }

  // --- music: kick / hat / bass loop with intensity layers -------------------

  startMusic() {
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this.nextBeat = this.now + 0.1;
    this.beat = 0;
    this.musicTimer = window.setInterval(() => this.schedule(), 60);
  }

  stopMusic() {
    this.playing = false;
    window.clearInterval(this.musicTimer);
  }

  setIntensity(v: number) {
    this.intensity = v;
  }

  private schedule() {
    if (!this.ctx || !this.musicBus) return;
    const bpm = 112 + this.intensity * 22;
    const sixteenth = 60 / bpm / 4;
    while (this.nextBeat < this.now + 0.2) {
      const at = this.nextBeat - this.now;
      const b = this.beat % 32;
      const bus = this.musicBus;
      if (b % 4 === 0) {
        this.tone(130, 0.18, 'sine', 0.5, at, 40, bus);
      }
      if (b % 2 === 1 || this.intensity > 0.5) this.noise(0.03, 8000, 1, 0.05 + this.intensity * 0.03, at, 'highpass', bus);
      if (b % 8 === 4 && this.intensity > 0.2) this.noise(0.12, 1800, 0.8, 0.18, at, 'bandpass', bus);
      const bassLine = [0, 0, 7, 0, 3, 3, 10, 5];
      if (b % 4 === 0 || (this.intensity > 0.6 && b % 2 === 0)) {
        const note = bassLine[Math.floor(b / 4) % 8];
        this.tone(55 * Math.pow(2, note / 12), sixteenth * 1.8, 'sawtooth', 0.09, at, undefined, bus);
      }
      if (this.intensity > 0.75 && b % 4 === 2) {
        const lead = [12, 15, 19, 15, 12, 10, 7, 10];
        this.tone(220 * Math.pow(2, lead[Math.floor(b / 4) % 8] / 12), sixteenth * 1.5, 'square', 0.035, at, undefined, bus);
      }
      this.beat++;
      this.nextBeat += sixteenth;
    }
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
