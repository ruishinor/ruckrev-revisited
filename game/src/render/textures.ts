// Procedural canvas textures (no image downloads except the brand mark).
import * as THREE from 'three';
import { TEAM_COLORS } from '../shared/constants';

let logo: HTMLImageElement | null = null;
const logoWaiters: (() => void)[] = [];

export function loadLogo(): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    if (logo && logo.complete && logo.naturalWidth) return resolve(logo);
    if (!logo) {
      logo = new Image();
      logo.decoding = 'async';
      logo.src = '/brand-mark.webp';
      logo.onload = () => logoWaiters.splice(0).forEach((f) => f());
      logo.onerror = () => logoWaiters.splice(0).forEach((f) => f());
    }
    logoWaiters.push(() => resolve(logo!));
  });
}

export function getLogo(): HTMLImageElement | null {
  return logo && logo.complete && logo.naturalWidth ? logo : null;
}

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function drawHex(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3 + Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Fallback vector version of the hex "R" mark while the image loads. */
export function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const img = getLogo();
  if (img) {
    ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    return;
  }
  drawHex(ctx, cx, cy, size * 0.48);
  ctx.fillStyle = '#b3241c';
  ctx.fill();
  drawHex(ctx, cx, cy, size * 0.41);
  ctx.fillStyle = '#0a1115';
  ctx.fill();
  ctx.fillStyle = '#efe6d6';
  ctx.font = `900 ${Math.round(size * 0.52)}px "Barlow Condensed", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('R', cx, cy + size * 0.03);
}

export function bannerTexture(title: string, sub: string, accent = '#e23b2e'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const draw = () => {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0d151a';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, c.width, 10);
    ctx.fillRect(0, c.height - 10, c.width, 10);
    drawMark(ctx, 90, 80, 118);
    drawMark(ctx, c.width - 90, 80, 118);
    ctx.fillStyle = '#f4efe6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 74px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText(title, c.width / 2, sub ? 64 : 82);
    if (sub) {
      ctx.font = '700 34px "Barlow Condensed", Arial, sans-serif';
      ctx.fillStyle = '#f0b9a8';
      ctx.fillText(sub, c.width / 2, 118);
    }
  };
  draw();
  const tex = canvasTex(c);
  loadLogo().then(() => {
    draw();
    tex.needsUpdate = true;
  });
  return tex;
}

export function flagTexture(team: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const draw = () => {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = TEAM_COLORS[team] ?? TEAM_COLORS[0];
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(0, 0, 256, 10);
    ctx.fillRect(0, 150, 256, 10);
    drawMark(ctx, 128, 80, 118);
  };
  draw();
  const tex = canvasTex(c);
  loadLogo().then(() => {
    draw();
    tex.needsUpdate = true;
  });
  return tex;
}

export function nameTagTexture(name: string, color: string, sub: string): { tex: THREE.CanvasTexture; aspect: number } {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = '800 44px "Barlow Condensed", Arial, sans-serif';
  const w = Math.min(512, Math.max(180, ctx.measureText(name).width + 60));
  c.width = w;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(8,13,16,0.72)';
  const r = 14;
  g.beginPath();
  g.roundRect(4, 4, w - 8, 60, r);
  g.fill();
  g.fillStyle = color;
  g.fillRect(14, 54, w - 28, 6);
  g.fillStyle = '#ffffff';
  g.font = '800 44px "Barlow Condensed", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, w / 2, 32);
  if (sub) {
    g.font = '700 26px "Barlow Condensed", Arial, sans-serif';
    g.fillStyle = '#ffe2b8';
    g.fillText(sub, w / 2, 82);
  }
  return { tex: canvasTex(c), aspect: w / 96 };
}

export function radialTexture(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvasTex(c);
}

/** Vertical fade used for light beams (opaque bottom, clear top). */
export function beamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  return canvasTex(c);
}

/** Dirt trail texture with footprints and stones; tiles along the ribbon. */
export function trailTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a07a52';
  ctx.fillRect(0, 0, 128, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    const v = 120 + rnd() * 70;
    ctx.fillStyle = `rgba(${v + 20},${v - 5},${v - 40},${0.25 + rnd() * 0.3})`;
    ctx.fillRect(rnd() * 128, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 22; i++) {
    ctx.fillStyle = `rgba(70,50,32,${0.18 + rnd() * 0.12})`;
    const x = 34 + rnd() * 60;
    const y = rnd() * 256;
    ctx.beginPath();
    ctx.ellipse(x, y, 5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // soft darker edges
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(60,45,25,0.55)');
  g.addColorStop(0.18, 'rgba(60,45,25,0)');
  g.addColorStop(0.82, 'rgba(60,45,25,0)');
  g.addColorStop(1, 'rgba(60,45,25,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const t = canvasTex(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Tileable water normal map from summed sine waves. */
export function waterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  // many waves with integer wave vectors (so the tile wraps) in unrelated directions: no visible grid
  const waves: [number, number, number, number][] = [
    [3, 1, 0.5, 0.0],
    [-2, 5, 0.36, 1.3],
    [7, -3, 0.2, 2.1],
    [1, -8, 0.16, 0.7],
    [-9, 4, 0.12, 4.0],
    [5, 6, 0.14, 5.2],
    [-13, -5, 0.07, 2.9],
    [11, 9, 0.06, 1.1],
    [4, -15, 0.05, 3.6],
  ];
  const k = (Math.PI * 2) / size;
  const h = (x: number, y: number) => {
    let v = 0;
    for (const [a, b, amp, ph] of waves) v += Math.sin((x * a + y * b) * k + ph) * amp;
    return v;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const nx = -dx * 3.2;
      const ny = -dy * 3.2;
      const nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Tileable ground detail as linear data: R = grass (clumps), G = dirt (grain and pebbles).
 * Each channel averages 0.5; the terrain shader turns it into a brightness multiplier around 1.
 */
export function groundDetailTexture(): THREE.DataTexture {
  const S = 256;
  let seed = 99;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // periodic value noise: lattices that wrap at the texture edge, so the result tiles
  const octave = (period: number) => {
    const L = new Float32Array(period * period).map(() => rnd());
    return (u: number, v: number) => {
      const fx = u * period;
      const fy = v * period;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const at = (x: number, y: number) => L[(y % period) * period + (x % period)];
      const a = at(x0, y0);
      const b = at(x0 + 1, y0);
      const c = at(x0, y0 + 1);
      const d = at(x0 + 1, y0 + 1);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  };
  const o8 = octave(8);
  const o16 = octave(16);
  const o32 = octave(32);
  const o64 = octave(64);
  const o128 = octave(128);
  const grass = new Float32Array(S * S);
  const dirt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const i = y * S + x;
      grass[i] = 0.24 * o8(u, v) + 0.26 * o16(u, v) + 0.26 * o32(u, v) + 0.24 * o64(u, v);
      dirt[i] = 0.3 * o16(u, v) + 0.3 * o32(u, v) + 0.2 * o64(u, v) + 0.2 * o128(u, v);
    }
  }
  // pebbles in the dirt: small light stones with a dark rim, wrapped at the edges
  for (let k = 0; k < 260; k++) {
    const cx = rnd() * S;
    const cy = rnd() * S;
    const r = 0.8 + rnd() * 2.2;
    const light = rnd() < 0.7;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d > 1.35) continue;
        const i = ((Math.floor(cy + dy) + S) % S) * S + ((Math.floor(cx + dx) + S) % S);
        dirt[i] += d < 1 ? (light ? 0.28 : -0.2) * (1 - d * d) : -0.12;
      }
    }
  }
  const data = new Uint8Array(S * S * 4);
  const fill = (src: Float32Array, ch: number, contrast: number) => {
    let mean = 0;
    for (const v of src) mean += v;
    mean /= src.length;
    let sd = 0;
    for (const v of src) sd += (v - mean) ** 2;
    sd = Math.sqrt(sd / src.length) || 1;
    for (let i = 0; i < src.length; i++) data[i * 4 + ch] = Math.max(0, Math.min(255, Math.round((0.5 + ((src[i] - mean) / sd) * contrast) * 255)));
  };
  fill(grass, 0, 0.16);
  fill(dirt, 1, 0.15);
  for (let i = 0; i < S * S; i++) data[i * 4 + 3] = 255;
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
