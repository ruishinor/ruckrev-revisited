// Frame cost of a solo match against the frame budgets in art/palette.json
// (art/STYLE.md, section 9).
//
//   npm run dev                                        (in another terminal)
//   node scripts/frame-budget.cjs [phone|desktop] [--sweep]
//
// Starts a solo match through the gate with a 45 lb pack, marches forward for six seconds and
// reads renderer.info for that frame. With --sweep it then pauses the match and puts the follow
// camera every 15 m around the course, looking ahead, behind and to both sides, with the
// ruckers walking alongside: the worst of those views is the number to keep under budget.
//
// Needs the dev server (its window.__rr hook) and Playwright with Chromium
// (npm i -D playwright && npx playwright install chromium); CHROMIUM=/path/to/chrome uses a
// browser installed some other way. Software WebGL is fine: draw calls and triangles don't
// depend on the GPU. Exits with 1 when a measured frame is over budget.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const phone = process.argv.includes('phone');
const sweep = process.argv.includes('--sweep');
const SPACING = 15;
const budgets = JSON.parse(readFileSync(join(__dirname, '..', 'art', 'palette.json'), 'utf8')).budgets;

/** Wait two frames and read renderer.info for the second. */
const readFrame = () =>
  new Promise((resolve) => {
    const R = window.__rr.renderer;
    let n = 0;
    const tick = () => {
      if (++n < 3) return requestAnimationFrame(tick);
      const i = R.renderer.info.render;
      resolve({ quality: R.quality, calls: i.calls, tris: i.triangles });
    };
    requestAnimationFrame(tick);
  });

/** Pose the follow camera at arc length s of the trail, turned by `turn` half-turns. */
const pose = ({ s, turn }) => {
  const app = window.__rr;
  const R = app.renderer;
  const w = app.world;
  const [x, z] = w.trail.point(s);
  const ahead = w.trail.heading(s);
  const h = ahead + turn * Math.PI;
  const target = R.camera.position.clone().set(x, w.heightAt(x, z), z);
  // the squad walks together: the player at the target, the others just ahead of it
  const fx = Math.sin(ahead);
  const fz = Math.cos(ahead);
  let k = 0;
  for (const p of app.match.players.values()) {
    const d = k === 0 ? 0 : 2 + 2.5 * k;
    const side = k === 0 ? 0 : k % 2 ? 1.6 : -1.6;
    const px = x + fx * d - fz * side;
    const pz = z + fz * d + fx * side;
    p.view.root.position.set(px, w.groundAt(px, pz), pz);
    p.view.root.rotation.y = ahead;
    k++;
  }
  R.camYaw = h;
  R.camPitch = 0.3;
  R.initialized = false;
  R.manualT = 0;
  R.follow(target, h, 0, 0.016, false, 0);
  // twice: the scenery re-culls on the first update after a jump
  R.worldView.update(0.016, 10, -1, R.camera, target);
  R.worldView.update(0.016, 10, -1, R.camera, target);
  // pickups in view (the paused match no longer packs them)
  app.match.pickupBatch?.update(0, app.match.clock, R.camera);
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = phone ? await browser.newContext({ ...devices['Pixel 7'] }) : await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dur=90`);
  await page.waitForSelector('.wordmark', { timeout: 30000 });
  await page.waitForFunction(() => window.__rr, null, { timeout: 10000 }).catch(() => {
    throw new Error('no window.__rr: run this against `npm run dev`, not a production build');
  });
  await page.waitForTimeout(3000);
  await page.click('[data-a="solo"]');
  await page.waitForSelector('.gate');
  await page.fill('input[name=name]', 'Budget');
  await page.fill('input[name=email]', 'budget@example.com');
  await page.click('button[type=submit]');
  await page.waitForSelector('.weights .wt');
  await page.click('.weights .wt[data-i="3"]');
  await page.click('[data-a="go"]');
  await page.waitForTimeout(4300);
  await page.keyboard.down('w');
  await page.waitForTimeout(6000);
  const frame = await page.evaluate(readFrame);
  const q = frame.quality;
  const maxCalls = budgets.frame_draw_calls[q];
  const maxTris = budgets.frame_tris[q];
  let over = frame.calls > maxCalls || frame.tris > maxTris;
  console.log(`${phone ? 'phone (Pixel 7)' : 'desktop (1280x720)'}, quality ${q}: budget ${maxCalls} draw calls, ${maxTris} triangles`);
  console.log(`  solo match, marching:  ${frame.calls} draw calls, ${frame.tris} triangles`);

  if (sweep) {
    await page.keyboard.up('w');
    await page.evaluate(() => window.__rr.pause());
    const length = await page.evaluate(() => window.__rr.world.trail.length);
    const views = [];
    for (let s = 0; s < length; s += SPACING) {
      for (const turn of [0, 0.5, 1, 1.5]) {
        await page.evaluate(pose, { s, turn });
        views.push({ s, turn, ...(await page.evaluate(readFrame)) });
      }
    }
    const worst = (k) => views.reduce((a, b) => (b[k] > a[k] ? b : a));
    const mean = (k) => Math.round(views.reduce((a, b) => a + b[k], 0) / views.length);
    const where = (v) => `${v.s} m along the trail, looking ${['ahead', 'right', 'back', 'left'][v.turn * 2]}`;
    const wc = worst('calls');
    const wt = worst('tris');
    console.log(`  course sweep, ${views.length} views:`);
    console.log(`    mean   ${mean('calls')} draw calls, ${mean('tris')} triangles`);
    console.log(`    worst  ${wc.calls} draw calls (${where(wc)}), ${wt.tris} triangles (${where(wt)})`);
    over = over || wc.calls > maxCalls || wt.tris > maxTris;
  }
  if (errors.length) console.log('page errors:', errors.slice(0, 3));
  console.log(over ? 'OVER BUDGET' : 'within budget');
  await browser.close();
  process.exit(over ? 1 : 0);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
