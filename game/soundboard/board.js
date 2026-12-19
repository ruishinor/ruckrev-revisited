// Ruck Rush sound board. Plays the game's own sound library (./audio, transpiled from
// game/src/audio) and keeps reviewers' verdicts and notes in the page's database:
// one document per sound and reviewer in the "feedback" collection.

import { AudioEngine } from './audio/engine.js';
import { GROUPS, LAYER, LAYERS, SOUNDS, effortFrom, fatigueFrom, footstep, heartFrom, outdoorsFrom, smoothEffort } from './audio/library.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ALL = [...SOUNDS, ...LAYERS];
const BY_ID = Object.fromEntries(ALL.map((d) => [d.id, d]));
const VERDICTS = [
  ['keep', 'Keep'],
  ['tweak', 'Tweak'],
  ['replace', 'Replace'],
];

// --- page state that survives a republish (claude.hot) ----------------------

const state = {
  variants: {},
  sim: { surface: 0, pace: 0.62, pack: 30, stamina: 80, progress: 0.4, music: true, trees: true, hill: false, stream: false, lake: false, crowd: false, flag: false },
  filter: 'all',
};

// --- audio ---------------------------------------------------------------------

const AC = window.AudioContext || window.webkitAudioContext;
const ctx = new AC({ latencyHint: 'interactive' });
const out = ctx.createGain();
out.gain.value = 0.8;
out.connect(ctx.destination);
const analyser = ctx.createAnalyser();
analyser.fftSize = 4096;
analyser.smoothingTimeConstant = 0.78;
out.connect(analyser);
const E = new AudioEngine(ctx, out);
let ready = false;

/** Audio may only start from a click: resume the context on every press. */
function wake() {
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

/** One-shots each get their own gain so "Stop everything" can silence them. */
const voices = new Set();
function playSound(def, params) {
  wake();
  const v = ctx.createGain();
  v.connect(E.sfx);
  const dur = def.play(E, E.now + 0.03, params, v);
  const rec = { v, end: E.now + dur + 0.5 };
  voices.add(rec);
  setTimeout(() => {
    voices.delete(rec);
    v.disconnect();
  }, (dur + 2) * 1000);
  return dur;
}

const layers = new Map();
function startLayer(id, params) {
  wake();
  let l = layers.get(id);
  if (!l) {
    l = LAYER[id].start(E, params);
    layers.set(id, l);
  }
  l.set(params);
  return l;
}
function stopLayer(id) {
  const l = layers.get(id);
  if (l) {
    l.stop();
    layers.delete(id);
  }
}

function stopEverything() {
  simStop();
  for (const id of [...layers.keys()]) stopLayer(id);
  for (const r of voices) {
    r.v.gain.setTargetAtTime(0, E.now, 0.03);
  }
  for (const b of document.querySelectorAll('[data-layer][aria-pressed=true]')) b.setAttribute('aria-pressed', 'false'), (b.textContent = 'Start');
  setNow('');
}

$('stopAll').addEventListener('click', stopEverything);
$('vol').addEventListener('input', (e) => out.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.03));

// keep the layers scheduled
let lastTick = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.2, (now - lastTick) / 1000);
  lastTick = now;
  simTick(dt);
  for (const l of layers.values()) l.update();
}, 40);

// --- the spectrum display --------------------------------------------------------

const scope = $('scope');
const g2 = scope.getContext('2d');
const bins = new Uint8Array(analyser.frequencyBinCount);
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastDraw = 0;
function draw(t) {
  requestAnimationFrame(draw);
  if (reduce && t - lastDraw < 250) return;
  lastDraw = t;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = scope.clientWidth;
  const h = scope.clientHeight;
  if (scope.width !== Math.round(w * dpr) || scope.height !== Math.round(h * dpr)) {
    scope.width = Math.round(w * dpr);
    scope.height = Math.round(h * dpr);
  }
  g2.setTransform(dpr, 0, 0, dpr, 0, 0);
  g2.clearRect(0, 0, w, h);
  analyser.getByteFrequencyData(bins);
  const n = Math.max(24, Math.min(160, Math.floor(w / 9)));
  const bw = w / n;
  const hz = ctx.sampleRate / analyser.fftSize;
  let loud = 0;
  for (let i = 0; i < n; i++) {
    // log-spaced bands from 40 Hz to 16 kHz
    const f0 = 40 * Math.pow(400, i / n);
    const f1 = 40 * Math.pow(400, (i + 1) / n);
    let m = 0;
    for (let k = Math.floor(f0 / hz); k <= Math.ceil(f1 / hz); k++) m = Math.max(m, bins[k] || 0);
    const v = m / 255;
    loud = Math.max(loud, v);
    // at rest the bars settle into a soft hill, like a quiet field recording
    const rest = 0.1 + 0.08 * Math.sin(i * 0.21 + (reduce ? 0 : t / 1400)) * Math.sin(i * 0.05 + 1);
    const bh = Math.max(rest * (h - 8), v * v * (h - 8));
    g2.fillStyle = v > 0.82 ? '#ffb22c' : v > 0.5 ? '#ff6d60' : '#e23b2e';
    g2.globalAlpha = 0.28 + 0.72 * v;
    g2.fillRect(i * bw + 1, h - bh, Math.max(1, bw - 2), bh);
  }
  g2.globalAlpha = 1;
  $('scopeHint').hidden = loud > 0.15 || !!$('now').textContent;
}
requestAnimationFrame(draw);

function setNow(text) {
  $('now').textContent = text;
}

// --- rendering the catalogue -----------------------------------------------------

function paramControls(def) {
  if (!def.params?.length) return '';
  if (LAYER[def.id]) {
    return `<div class="params">${def.params
      .map((p) => `<label>${esc(p.label)}<input type="range" min="${p.min ?? 0}" max="${p.max ?? 1}" step="0.01" value="${p.def}" data-param="${esc(p.key)}" id="p-${def.id}-${p.key}"></label>`)
      .join('')}</div>`;
  }
  return def.params
    .map((p) => {
      const cur = state.variants[def.id]?.[p.key] ?? p.def;
      return `<div class="chips" role="group" aria-label="${esc(p.label)}">${p.choices
        .map((c) => `<button type="button" class="chip" data-key="${esc(p.key)}" data-val="${c.value}" aria-pressed="${c.value === cur}">${esc(c.label)}</button>`)
        .join('')}</div>`;
    })
    .join('');
}

function card(def) {
  const layer = !!LAYER[def.id];
  return `<article class="card locked" id="s-${def.id}" data-id="${def.id}">
  <h3>${esc(def.name)} <span class="rev">v${def.rev}</span></h3>
  <p class="when">${esc(def.when)}</p>
  <div class="play">${
    layer
      ? `<button type="button" class="btn go" data-layer="${def.id}" aria-pressed="false" disabled>Start</button>`
      : `<button type="button" class="btn go pbtn" data-play="${def.id}" disabled>Play<i></i></button>`
  }</div>
  ${paramControls(def)}
  <span class="badge"></span>
  <div class="verdict" role="group" aria-label="Verdict on ${esc(def.name)}">${VERDICTS.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="false">${l}</button>`).join('')}</div>
  <textarea id="note-${def.id}" aria-label="What should change in ${esc(def.name)}" placeholder="What should change?"></textarea>
  <p class="saved"></p>
  <div class="others"></div>
</article>`;
}

function render() {
  $('nav').innerHTML =
    `<a href="#match">Match mix</a>` +
    GROUPS.map((g) => `<a href="#${slug(g)}">${esc(g)}</a>`).join('') +
    `<a href="#general">Overall</a>` +
    `<div class="filters chips" role="group" aria-label="Show">${[
      ['all', 'All'],
      ['todo', 'To review'],
      ['tweak', 'Tweak'],
      ['replace', 'Replace'],
    ]
      .map(([v, l]) => `<button type="button" class="chip" data-filter="${v}" aria-pressed="${state.filter === v}">${l}</button>`)
      .join('')}</div>`;
  $('groups').innerHTML = GROUPS.map((g) => {
    const defs = ALL.filter((d) => d.group === g);
    return `<section class="wrap group" id="${slug(g)}"><h2>${esc(g)}</h2><div class="grid">${defs.map(card).join('')}</div></section>`;
  }).join('');
}

// --- playing from the cards ---------------------------------------------------------

function paramsOf(def) {
  const p = Object.fromEntries((def.params ?? []).map((x) => [x.key, x.def]));
  return { ...p, ...(state.variants[def.id] ?? {}) };
}

function animate(btn, dur) {
  const bar = btn.querySelector('i');
  if (!bar) return;
  bar.style.transition = 'none';
  bar.style.transform = 'scaleX(0)';
  requestAnimationFrame(() => {
    bar.style.transition = `transform ${dur}s linear`;
    bar.style.transform = 'scaleX(1)';
  });
  setTimeout(() => {
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(0)';
  }, dur * 1000 + 100);
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const cardEl = t.closest('.card');
  if (t.dataset.play) {
    const def = BY_ID[t.dataset.play];
    const dur = playSound(def, paramsOf(def));
    setNow(`Playing: ${def.name}`);
    animate(t, dur);
  } else if (t.dataset.key && cardEl) {
    // a variant chip: select it and play it
    const def = BY_ID[cardEl.dataset.id];
    state.variants[def.id] = { ...(state.variants[def.id] ?? {}), [t.dataset.key]: +t.dataset.val };
    for (const b of t.parentElement.querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(b === t));
    if (ready) {
      const dur = playSound(def, paramsOf(def));
      setNow(`Playing: ${def.name} · ${t.textContent}`);
      animate(cardEl.querySelector('[data-play]'), dur);
    }
  } else if (t.dataset.layer) {
    const id = t.dataset.layer;
    const on = t.getAttribute('aria-pressed') !== 'true';
    if (on) {
      simStop();
      const params = Object.fromEntries([...cardEl.querySelectorAll('[data-param]')].map((i) => [i.dataset.param, +i.value]));
      startLayer(id, params);
      setNow(`Playing: ${BY_ID[id].name}`);
    } else stopLayer(id);
    t.setAttribute('aria-pressed', String(on));
    t.textContent = on ? 'Stop' : 'Start';
  } else if (t.dataset.v && cardEl) {
    setVerdict(cardEl.dataset.id, t.dataset.v);
  } else if (t.dataset.filter) {
    state.filter = t.dataset.filter;
    for (const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b === t));
    applyFilter();
  }
});

document.addEventListener('input', (e) => {
  const i = e.target;
  if (i.dataset?.param) {
    const id = i.closest('.card').dataset.id;
    layers.get(id)?.set({ [i.dataset.param]: +i.value });
  }
});

// --- the match simulator -----------------------------------------------------------------

const SURFACES = ['Trail', 'Grass', 'Sand', 'Mud', 'Water', 'Rock'];
const PACES = [
  ['Standing', 0],
  ['Ruck pace', 0.62],
  ['Sprint', 1],
];
const PACKS = [10, 20, 30, 45];
const sim = { on: false, nextStep: 0, foot: 0, effort: 0, own: new Set() };

function simChips() {
  const s = state.sim;
  $('simSurface').innerHTML = SURFACES.map((n, i) => `<button type="button" class="chip" data-sim="surface" data-val="${i}" aria-pressed="${s.surface === i}">${n}</button>`).join('');
  $('simPace').innerHTML = PACES.map(([n, v]) => `<button type="button" class="chip" data-sim="pace" data-val="${v}" aria-pressed="${s.pace === v}">${n}</button>`).join('');
  $('simPack').innerHTML = PACKS.map((v) => `<button type="button" class="chip" data-sim="pack" data-val="${v}" aria-pressed="${s.pack === v}">${v} lb</button>`).join('');
  for (const k of ['music', 'trees', 'hill', 'stream', 'lake', 'crowd', 'flag']) $(`sim${k[0].toUpperCase()}${k.slice(1)}`).checked = s[k];
  $('simStamina').value = s.stamina;
  $('simProgress').value = s.progress;
  simLabels();
}
function simLabels() {
  $('simStaminaOut').textContent = `${state.sim.stamina}%${state.sim.stamina < 20 ? ' · heartbeat' : ''}`;
  $('simProgressOut').textContent = `${Math.round(state.sim.progress * 100)}%`;
}

for (const id of ['simSurface', 'simPace', 'simPack']) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('[data-sim]');
    if (!b) return;
    state.sim[b.dataset.sim] = +b.dataset.val;
    for (const c of b.parentElement.children) c.setAttribute('aria-pressed', String(c === b));
  });
}
for (const k of ['music', 'trees', 'hill', 'stream', 'lake', 'crowd', 'flag']) {
  $(`sim${k[0].toUpperCase()}${k.slice(1)}`).addEventListener('change', (e) => (state.sim[k] = e.target.checked));
}
$('simStamina').addEventListener('input', (e) => {
  state.sim.stamina = +e.target.value;
  simLabels();
});
$('simProgress').addEventListener('input', (e) => {
  state.sim.progress = +e.target.value;
  simLabels();
});
$('simGo').addEventListener('click', () => (sim.on ? simStop() : simStart()));

function simLayer(id, params) {
  sim.own.add(id);
  return startLayer(id, params);
}
function simDrop(id) {
  sim.own.delete(id);
  stopLayer(id);
}

function simStart() {
  // the simulator owns the layers while it runs
  for (const id of [...layers.keys()]) stopLayer(id);
  for (const b of document.querySelectorAll('[data-layer][aria-pressed=true]')) b.setAttribute('aria-pressed', 'false'), (b.textContent = 'Start');
  wake();
  sim.on = true;
  sim.nextStep = E.now + 0.15;
  sim.effort = 0.3;
  $('simGo').textContent = 'Stop';
  setNow('Playing: match mix');
}

function simStop() {
  if (!sim.on) return;
  sim.on = false;
  for (const id of [...sim.own]) simDrop(id);
  $('simGo').textContent = 'Start rucking';
  setNow('');
}

function simTick(dt) {
  if (!sim.on) return;
  const s = state.sim;
  const moving = s.pace > 0;
  const sprint = s.pace >= 1;
  if (!moving) sim.nextStep = E.now + 0.1;
  while (moving && sim.nextStep < E.now + 0.12) {
    sim.foot ^= 1;
    footstep(E, sim.nextStep, { surface: s.surface, speed: s.pace, sprint, pack: s.pack, foot: sim.foot });
    sim.nextStep += (sprint ? 0.27 : 0.36) * (0.97 + Math.random() * 0.06);
  }
  // the same mapping the game uses (game/src/audio/library.ts)
  const effort = effortFrom({ started: true, moving, speed01: s.pace, sprint, grade: s.hill ? 0.14 : 0, loadLb: s.pack, carried: false, frozen: false });
  sim.effort = smoothEffort(sim.effort, effort, dt);
  simLayer('breathing', { effort: sim.effort, fatigue: fatigueFrom(s.stamina) });
  const heart = heartFrom(s.stamina);
  if (heart > 0) simLayer('heartbeat', { strength: heart });
  else simDrop('heartbeat');
  if (s.flag) simLayer('flag-cloth', { speed: s.pace });
  else simDrop('flag-cloth');
  simLayer('outdoors', outdoorsFrom(s.trees ? 0.85 : 0.15));
  if (s.stream || s.lake) simLayer('waterside', { stream: s.stream ? 0.9 : 0, lake: s.lake ? 0.9 : 0 });
  else simDrop('waterside');
  if (s.crowd) simLayer('crowd', { near: 0.9, excite: moving ? 0.8 : 0.15 });
  else simDrop('crowd');
  if (s.music) simLayer('music', { intensity: 0.3 + 0.7 * s.progress });
  else simDrop('music');
}

// --- feedback ------------------------------------------------------------------------------

let db = null;
let user = null;
let me = '';
const docs = new Map(); // doc id -> data, everyone's
const mine = new Map(); // sound id -> my latest data (local first)
const writing = new Map(); // doc id -> promise chain
const timers = new Map();

const safe = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');
const docId = (soundId) => `${soundId}--${safe(me || 'me')}`;

function setVerdict(id, verdict) {
  if (!db) return;
  const cur = mine.get(id) ?? {};
  const next = { ...cur, verdict: cur.verdict === verdict ? '' : verdict };
  mine.set(id, next);
  paintCard(id);
  save(id);
}

function noteChanged(id, text) {
  if (!db) return;
  mine.set(id, { ...(mine.get(id) ?? {}), note: text, draft: true });
  savedLabel(id, 'Saving…');
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => save(id), 900),
  );
}

function save(id) {
  const local = mine.get(id) ?? {};
  const def = BY_ID[id];
  const data = { sound: id, rev: def ? def.rev : 0, verdict: local.verdict ?? '', note: local.note ?? '', by: me, at: new Date().toISOString() };
  const key = docId(id);
  const prev = writing.get(key) ?? Promise.resolve();
  const p = prev
    .then(() => db.doc(`feedback/${key}`).set(data))
    .then(() => {
      if (writing.get(key) === p) {
        mine.set(id, { ...(mine.get(id) ?? {}), draft: false });
        savedLabel(id, 'Saved');
      }
    })
    .catch(() => savedLabel(id, 'Not saved: you may only have view access'));
  writing.set(key, p);
}

function savedLabel(id, text) {
  const el = id === '_general' ? $('generalSaved') : document.querySelector(`#s-${CSS.escape(id)} .saved`);
  if (el) el.textContent = text;
}

/** Updates one card in place from the saved notes (never touching a field being typed in). */
async function paintCard(id) {
  const def = BY_ID[id];
  const el = id === '_general' ? $('generalBox') : $(`s-${id}`);
  if (!el) return;
  const m = mine.get(id) ?? {};
  if (def) {
    for (const b of el.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', String(m.verdict === b.dataset.v));
    const badge = el.querySelector('.badge');
    const stale = m.verdict && m.rev !== undefined && m.rev < def.rev;
    badge.classList.toggle('on', !!stale);
    badge.textContent = stale ? `Changed since your note (v${m.rev} → v${def.rev}): listen again` : '';
  }
  const ta = id === '_general' ? $('generalNote') : el.querySelector('textarea');
  if (document.activeElement !== ta && !m.draft && ta.value !== (m.note ?? '')) ta.value = m.note ?? '';
  // other reviewers' notes, names resolved now (ids only are stored)
  const others = [...docs.values()].filter((d) => d.sound === id && d.by !== me && (d.note || d.verdict));
  const box = id === '_general' ? $('generalOthers') : el.querySelector('.others');
  let names = {};
  if (others.length && user) {
    try {
      names = await user.profiles(others.map((d) => d.by));
    } catch {
      names = {};
    }
  }
  box.innerHTML = others
    .map((d) => `<p><b>${esc(names[d.by]?.name || 'Someone')}</b>${d.verdict ? ` · ${esc(d.verdict)}` : ''}${d.rev && def && d.rev < def.rev ? ` · on v${esc(d.rev)}` : ''}${d.note ? `: ${esc(d.note)}` : ''}</p>`)
    .join('');
}

function paintAll() {
  for (const d of ALL) paintCard(d.id);
  paintCard('_general');
  tally();
  applyFilter();
}

function tally() {
  let keep = 0,
    tweak = 0,
    replace = 0;
  for (const d of ALL) {
    const v = mine.get(d.id)?.verdict;
    if (v === 'keep') keep++;
    else if (v === 'tweak') tweak++;
    else if (v === 'replace') replace++;
  }
  const todo = ALL.length - keep - tweak - replace;
  $('tally').innerHTML = [
    ['', todo, 'to review'],
    ['', keep, 'keep'],
    ['t', tweak, 'tweak'],
    ['r', replace, 'replace'],
  ]
    .map(([c, n, l]) => `<div class="${c}"><b>${n}</b><span>${l}</span></div>`)
    .join('');
}

function applyFilter() {
  const f = state.filter;
  for (const d of ALL) {
    const el = $(`s-${d.id}`);
    if (!el) continue;
    const v = mine.get(d.id)?.verdict || '';
    el.hidden = f === 'all' ? false : f === 'todo' ? !!v : v !== f;
  }
}

document.addEventListener('input', (e) => {
  const ta = e.target;
  if (ta.tagName !== 'TEXTAREA') return;
  if (ta.id === 'generalNote') noteChanged('_general', ta.value);
  else {
    const c = ta.closest('.card');
    if (c) noteChanged(c.dataset.id, ta.value);
  }
});

async function connect() {
  const use = window.claude?.use;
  if (!use) return noDb();
  try {
    [db, user] = await Promise.all([use('db'), use('user')]);
  } catch {
    db = null;
  }
  if (!db) return noDb();
  if (user) {
    try {
      me = (await user.id()) || '';
    } catch {
      me = '';
    }
  }
  for (const el of document.querySelectorAll('.card.locked')) el.classList.remove('locked');
  const slow = setTimeout(() => status('Saved notes are slow to load; your new notes still save.'), 10000);
  db.collection('feedback').onSnapshot(
    (snap) => {
      clearTimeout(slow);
      docs.clear();
      for (const d of snap.docs) docs.set(d.id, d.data());
      for (const d of docs.values()) {
        if (d.by !== me) continue;
        const local = mine.get(d.sound);
        // a draft being typed wins over what the server has
        if (local?.draft) continue;
        mine.set(d.sound, { verdict: d.verdict, note: d.note, rev: d.rev });
      }
      paintAll();
      if (ready) status('Ready');
    },
    () => {
      clearTimeout(slow);
      status('Could not load saved notes.');
    },
  );
}

function noDb() {
  for (const el of document.querySelectorAll('.card')) el.classList.add('locked');
  $('generalBox').classList.add('locked');
  status('Notes cannot be saved in this view. Open the page on claude.ai while signed in to leave feedback.');
}

function status(text) {
  $('status').textContent = text;
}

// --- markdown export: every sound with its verdict and notes ---------------------------------

addEventListener('claude:export', (e) =>
  e.detail.setRows(
    '#groups',
    ALL.map((d) => ({
      Sound: d.name,
      Group: d.group,
      Version: `v${d.rev}`,
      'When it plays': d.when,
      'Your verdict': mine.get(d.id)?.verdict || '',
      'Your note': mine.get(d.id)?.note || '',
      'Other notes': [...docs.values()]
        .filter((x) => x.sound === d.id && x.by !== me && x.note)
        .map((x) => x.note)
        .join(' / '),
    })),
  ),
);

// --- boot ----------------------------------------------------------------------------------------

function start(data) {
  if (data && typeof data === 'object') {
    if (data.variants) state.variants = data.variants;
    if (data.sim) Object.assign(state.sim, data.sim);
    if (data.filter) state.filter = data.filter;
  }
  render();
  simChips();
  tally();
  applyFilter();
  window.claude?.hot?.snapshot?.(() => state);
  E.warm(
    (k) => status(`Preparing sounds ${Math.round(k * 100)}%`),
    () => {
      ready = true;
      for (const b of document.querySelectorAll('[data-play],[data-layer],#simGo')) b.disabled = false;
      status(db ? 'Ready' : 'Ready. Notes connect when the page is opened on claude.ai.');
    },
  );
  connect();
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
