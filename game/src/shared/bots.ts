// AI ruckers. They follow the trail, chase water and gold, pace themselves,
// tape hotspots (most of the time), protect the flag and carry teammates.

import { CARRY_RADIUS, FLAG_PASS_RADIUS, SHUFFLE_FORM_SECONDS } from './constants';
import type { Host, HPlayer } from './host';
import { dist2, mulberry32 } from './math';
import type { MoveIntent } from './physics';

export interface BotBrain {
  rng: () => number;
  aggr: number;
  skill: number;
  lane: number;
  laneTarget: number;
  laneT: number;
  s: number;
  sprinting: boolean;
  resting: boolean;
  footState: number;
  fixDecision: 'none' | 'fix' | 'ignore';
  fixDelay: number;
  carryCd: number;
  stuckT: number;
  avoidT: number;
}

export function makeBrain(seedRng: () => number): BotBrain {
  const rng = mulberry32(Math.floor(seedRng() * 1e9));
  return {
    rng,
    aggr: 0.25 + rng() * 0.65,
    skill: 0.55 + rng() * 0.4,
    lane: (rng() * 2 - 1) * 1.6,
    laneTarget: 0,
    laneT: 0,
    s: -1,
    sprinting: false,
    resting: false,
    footState: 0,
    fixDecision: 'none',
    fixDelay: 0,
    carryCd: 3,
    stuckT: 0,
    avoidT: 0,
  };
}

export interface BotThought {
  intent: MoveIntent;
  fixing: boolean;
  act?: 'carry' | 'pass';
}

function wrapDiff(a: number, b: number, L: number): number {
  let d = (a - b) % L;
  if (d > L / 2) d -= L;
  if (d < -L / 2) d += L;
  return d;
}

export function botThink(host: Host, p: HPlayer, dt: number): BotThought {
  const out: BotThought = { intent: { x: 0, z: 0, sprint: false }, fixing: false };
  const b = p.brain!;
  const W = host.world;
  const m = p.m;
  const L = W.trail.length;
  if (p.carriedBy >= 0 || p.frozenT > 0) return out;

  b.carryCd -= dt;
  b.avoidT = Math.max(0, b.avoidT - dt);
  const flag = host.flagOf(p.team);
  const flagFalling = !!flag && flag.state === 1;

  // Feet first: most bots tape hotspots, some learn the hard way.
  const foot = p.hotspot ? 1 : p.blister ? 2 : 0;
  if (foot !== b.footState) {
    b.footState = foot;
    if (foot) {
      b.fixDecision = b.rng() < (foot === 1 ? b.skill : 0.8) ? 'fix' : 'ignore';
      b.fixDelay = 0.4 + b.rng() * (foot === 1 ? 2.4 : 5);
    } else {
      b.fixDecision = 'none';
    }
  }
  if (foot && b.fixDecision === 'fix' && !p.bonked && p.carrying < 0 && !flagFalling) {
    b.fixDelay -= dt;
    if (b.fixDelay <= 0) {
      out.fixing = m.speed < 1;
      return out;
    }
  }

  // Tired flag carrier hands the flag to a teammate.
  if (flag && flag.state === 0 && flag.carrier === p.n && m.stamina < 28 && p.passCd <= 0) {
    const mate = host.players.find(
      (q) => q !== p && q.team === p.team && !q.gone && !q.bonked && q.carriedBy < 0 && q.frozenT <= 0 && q.m.stamina > 40 &&
        dist2(q.m.x, q.m.z, m.x, m.z) < FLAG_PASS_RADIUS * FLAG_PASS_RADIUS * 0.8,
    );
    if (mate) out.act = 'pass';
  }

  // Buddy carry.
  let carryTarget: HPlayer | undefined;
  if (p.carrying >= 0) {
    const q = host.players[p.carrying];
    if (m.stamina < 18 || (q && q.m.stamina > 88)) out.act = 'carry';
  } else if (!out.act && b.carryCd <= 0 && m.stamina > 55 && !p.bonked && p.lb <= 31) {
    for (const q of host.players) {
      if (q === p || q.team !== p.team || q.gone || !q.bonked || q.carriedBy >= 0 || q.carrying >= 0) continue;
      const d = dist2(q.m.x, q.m.z, m.x, m.z);
      if (d < 12 * 12) {
        carryTarget = q;
        if (d < (CARRY_RADIUS - 0.6) ** 2) {
          out.act = 'carry';
          b.carryCd = 10;
        }
        break;
      }
    }
  }

  // Rest when nearly empty (realistic, and it shows the cost of over-pacing).
  if (b.resting) {
    if (m.stamina > 40 + 25 * (1 - b.aggr) || host.isFinalPush || flagFalling) b.resting = false;
    else return out;
  } else if (m.stamina < 7 && !p.bonked && !flagFalling && p.carrying < 0) {
    b.resting = b.rng() < 0.55;
    if (b.resting) return out;
  }

  // Track progress along the loop.
  let near = W.trail.nearest(m.x, m.z, b.s >= 0 ? b.s : undefined, 40);
  if (near.d > 30) near = W.trail.nearest(m.x, m.z);
  b.s = near.s;

  let tx: number | undefined;
  let tz: number | undefined;
  let urgent = false;
  if (flagFalling && flag && dist2(flag.x, flag.z, m.x, m.z) < 20 * 20) {
    tx = flag.x;
    tz = flag.z;
    urgent = true;
  } else if (carryTarget) {
    tx = carryTarget.m.x;
    tz = carryTarget.m.z;
  } else if (
    host.cadre &&
    !host.cadre.resolved &&
    host.cadre.type === 'huddle' &&
    flag &&
    flag.state === 0 &&
    flag.carrier !== p.n
  ) {
    const c = host.players[flag.carrier];
    if (c && dist2(c.m.x, c.m.z, m.x, m.z) > 6 * 6) {
      const [ctx, ctz] = W.trail.tangent(W.trailInfo(c.m.x, c.m.z).s);
      tx = c.m.x + ctx * 3;
      tz = c.m.z + ctz * 3;
      urgent = dist2(c.m.x, c.m.z, m.x, m.z) > 14 * 14;
    }
  }

  if (tx === undefined && b.avoidT <= 0) {
    // Pickups worth a detour.
    const [ttx, ttz] = W.trail.tangent(b.s);
    let bestD = Infinity;
    for (const k of host.pickups) {
      if (!k.active) continue;
      const want =
        k.k === 's' ? 34 : k.k === 'e' ? (m.stamina < 92 ? 18 : 0) : m.stamina < 80 + 10 * b.skill ? 15 : 0;
      if (!want) continue;
      const dx = k.x - m.x;
      const dz = k.z - m.z;
      const d = dx * dx + dz * dz;
      if (d > want * want || d >= bestD) continue;
      if (dx * ttx + dz * ttz < -3) continue;
      if (W.isBlocked((k.x + m.x) / 2, (k.z + m.z) / 2)) continue;
      bestD = d;
      tx = k.x;
      tz = k.z;
    }
  }

  if (tx === undefined || tz === undefined) {
    b.laneT -= dt;
    if (b.laneT <= 0) {
      b.laneT = 2 + b.rng() * 4;
      b.laneTarget = (b.rng() * 2 - 1) * 2.1;
    }
    b.lane += (b.laneTarget - b.lane) * Math.min(1, dt * 0.8);
    const ahead = b.s + 12;
    const [px, pz] = W.trail.point(ahead);
    const [atx, atz] = W.trail.tangent(ahead);
    tx = px - atz * b.lane;
    tz = pz + atx * b.lane;
  }

  // Team cohesion: stay near the flag so it can be saved.
  let mag = 1;
  let push = false;
  if (flag && flag.state === 0 && flag.carrier !== p.n && !urgent) {
    const c = host.players[flag.carrier];
    if (c && !c.gone) {
      const cs = W.trailInfo(c.m.x, c.m.z).s;
      if (cs >= 0) {
        const ds = wrapDiff(cs, b.s, L);
        if (ds > 32) push = true;
        else if (ds < -26 && !c.bot) mag = 0.62;
      }
    }
  }

  // Pace with hysteresis, in bursts: a ruck shuffle lasts a few seconds, then
  // the bot marches until its form has recovered (shuffleT back to 0).
  const startAt = 90 - 32 * b.aggr - (host.isFinalPush ? 25 : 0);
  const stopAt = 42 - 26 * b.aggr - (host.isFinalPush ? 22 : 0);
  const burst = SHUFFLE_FORM_SECONDS * (0.55 + 0.45 * b.aggr);
  if (b.sprinting) {
    if (m.stamina < stopAt || m.shuffleT > burst) b.sprinting = false;
  } else if (m.stamina > startAt || (m.shuffleT === 0 && m.stamina > stopAt + 18 && b.aggr > 0.35)) {
    b.sprinting = true;
  }
  let sprint = b.sprinting;
  if ((urgent || push) && m.stamina > 14) sprint = true;
  if (m.grade > 0.2 && !urgent && b.aggr < 0.7) sprint = false;
  if (p.carrying >= 0) sprint = false;

  const dx = tx - m.x;
  const dz = tz - m.z;
  const d = Math.hypot(dx, dz) || 1;
  out.intent = { x: (dx / d) * mag, z: (dz / d) * mag, sprint };

  // Unstick: if we push but do not move, fall back to the trail for a while.
  if (!p.bonked && m.speed < 0.8) {
    b.stuckT += dt;
    if (b.stuckT > 1.5) {
      b.stuckT = 0;
      b.avoidT = 2.5;
    }
  } else b.stuckT = 0;
  return out;
}
