// Shareable result card (1080 x 1350 PNG) with Rucking Revolution branding.
import { TEAM_COLORS, type Unit } from '../shared/constants';
import { fmtAvgPace, fmtDist, fmtInt, ordinal, packLabel, paceUnit, scoreIn, scoreUnit, tierFor } from '../shared/format';
import { Noise2D } from '../shared/math';
import type { ResultRow } from '../shared/protocol';
import { drawMark, loadLogo } from '../render/textures';

export interface CardData {
  row: ResultRow;
  total: number;
  unit: Unit;
  mode: 'team' | 'rivals' | 'solo';
  teamLine: string;
  duration: number;
  url: string;
}

const W = 1080;
const H = 1350;

function topo(ctx: CanvasRenderingContext2D) {
  const n = new Noise2D(9);
  ctx.save();
  ctx.lineWidth = 2;
  for (let level = -0.6; level <= 0.6; level += 0.12) {
    ctx.strokeStyle = `rgba(255,255,255,${0.035 + (level + 0.6) * 0.02})`;
    for (let y = 0; y < H; y += 12) {
      for (let x = 0; x < W; x += 12) {
        const v = n.fbm(x / 380, y / 380, 3);
        const v2 = n.fbm((x + 12) / 380, y / 380, 3);
        const v3 = n.fbm(x / 380, (y + 12) / 380, 3);
        if ((v - level) * (v2 - level) < 0 || (v - level) * (v3 - level) < 0) {
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fillRect(x, y, 3, 3);
        }
      }
    }
  }
  ctx.restore();
}

function hexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

export async function renderCard(d: CardData): Promise<HTMLCanvasElement> {
  await loadLogo();
  try {
    await document.fonts?.load('italic 900 100px "Barlow Condensed"');
    await document.fonts?.load('800 40px "Barlow Condensed"');
  } catch {
    /* fonts optional */
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#111b21');
  bg.addColorStop(0.55, '#0a1115');
  bg.addColorStop(1, '#1a0b09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  topo(ctx);
  // red slash
  ctx.save();
  ctx.translate(W, 0);
  ctx.rotate(0.35);
  ctx.fillStyle = 'rgba(196,42,31,0.18)';
  ctx.fillRect(-520, -200, 260, 1900);
  ctx.restore();
  ctx.fillStyle = '#c42a1f';
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 14, W, 14);

  const font = (style: string, size: number) => `${style} ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
  ctx.textBaseline = 'alphabetic';

  // header
  drawMark(ctx, 130, 140, 150);
  ctx.fillStyle = '#f4efe6';
  ctx.font = font('italic 900', 96);
  ctx.textAlign = 'left';
  ctx.fillText('RUCK RUSH', 230, 148);
  ctx.font = font('800', 34);
  ctx.fillStyle = '#ff8a7a';
  ctx.fillText('BY RUCKING REVOLUTION', 234, 194);

  const row = d.row;
  const unit = d.unit;
  // name + placement
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe6c7';
  ctx.font = font('800', 46);
  ctx.fillText(row.name.toUpperCase(), W / 2, 318);
  ctx.font = font('italic 900', 40);
  ctx.fillStyle = TEAM_COLORS[row.team] ?? '#fff';
  ctx.fillText(`${ordinal(row.place).toUpperCase()} OF ${d.total}  ·  ${d.teamLine}`, W / 2, 372);

  // score
  const score = fmtInt(scoreIn(unit, row.score));
  ctx.fillStyle = '#8b0000';
  ctx.font = font('italic 900', 250);
  ctx.fillText(score, W / 2 + 6, 604);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(score, W / 2, 596);
  ctx.font = font('800', 46);
  ctx.fillStyle = '#b5c0c5';
  ctx.fillText(unit === 'kg' ? 'KILOGRAM-KILOMETRES' : 'POUND-MILES', W / 2, 662);

  // tier badge
  const { tier, index } = tierFor(row.score);
  const by = 790;
  hexPath(ctx, W / 2, by, 92);
  ctx.fillStyle = 'rgba(196,42,31,0.35)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#ff8a7a';
  ctx.stroke();
  ctx.fillStyle = '#ffd24a';
  ctx.font = font('900', 40);
  ctx.fillText('★'.repeat(index + 1), W / 2, by + 14);
  ctx.font = font('italic 900', 66);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(tier.name, W / 2, by + 150);

  // stats grid
  const stats: [string, string][] = [
    [fmtDist(unit, row.distU), 'DISTANCE'],
    [packLabel(row.unit, row.w), 'PACK'],
    [`${fmtAvgPace(unit, row.distU, d.duration)}${paceUnit(unit)}`, 'AVG PACE'],
    [`${row.stats.hotspotsFixed}/${row.stats.hotspots}`, 'HOTSPOTS TAPED'],
    [String(row.stats.water + row.stats.electro), 'HYDRATION'],
    [String(row.stats.flagSaves + row.stats.carries), 'FLAG SAVES + CARRIES'],
  ];
  const gx = 90;
  const gy = 1010;
  const cw = (W - gx * 2) / 3;
  stats.forEach(([v, l], i) => {
    const x = gx + (i % 3) * cw + cw / 2;
    const y = gy + Math.floor(i / 3) * 120;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(x - cw / 2 + 8, y - 62, cw - 16, 108, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = font('italic 900', 48);
    ctx.fillText(v, x, y);
    ctx.fillStyle = '#9aa7ad';
    ctx.font = font('800', 22);
    ctx.fillText(l, x, y + 32);
  });

  // footer
  ctx.fillStyle = '#ffe6c7';
  ctx.font = font('800', 36);
  ctx.fillText('THINK YOU CAN CARRY MORE?', W / 2, 1258);
  ctx.fillStyle = '#ff8a7a';
  ctx.font = font('italic 900', 40);
  const host = d.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  ctx.fillText(`PLAY FREE: ${host.toUpperCase()}  ·  RUCKINGREVOLUTION.ORG`, W / 2, 1306);
  void scoreUnit;
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}
