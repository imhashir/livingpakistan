// Browser regression tests for fixes that only show up in a real page (WebGL loop, layout, touch).
// Serves the current dist/ on its own port with vite preview, runs every check in headless
// Chromium on SwiftShader with Google Analytics blocked, and exits non-zero on any failure.
//
//   npm run build && npm run test:e2e           # PORT=4330 by default; DIST=dist
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const PORT = +(process.env.PORT || 4330), DIST = path.resolve(ROOT, process.env.DIST || 'dist');
const BASE = `http://127.0.0.1:${PORT}`;
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const GA = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net/;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };

// a hash skips the desktop intro fly-in, so the map is still from the start
async function open(browser, { mobile = false, query = 'quality=low', hash = '#e2e' } = {}) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('livingpakistan.welcome.v1', 'seen'); } catch {} });
  await ctx.route(GA, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !GA.test(m.location().url || '')) errors.push(m.text()); });
  await page.goto(`${BASE}/?${query}${hash}`);
  await page.waitForFunction(() => window.__livingpakistan_ready, null, { timeout: 120000 });
  await page.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden')));
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
const drawn = (page) => page.evaluate(() => window.__livingpakistan.stage.drawn);
async function drawsAfter(page, fn, ms = 600) { const a = await drawn(page); await page.evaluate(fn); await page.waitForTimeout(ms); return (await drawn(page)) - a; }

const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
let browser;
try {
  for (let i = 0; ; i++) { try { if ((await fetch(`${BASE}/`)).ok) break; } catch {} if (i > 100) throw new Error(`vite preview did not start on ${PORT}`); await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch({ args: GL_ARGS });

  // ---- on-demand rendering (PR #2): still → no frames; every visible change → at least one
  {
    const { ctx, page, errors } = await open(browser);
    await page.mouse.move(2, 2); await page.waitForTimeout(1200);
    const still = await drawsAfter(page, () => {}, 2500);
    check('F1 a still map draws no frames (low tier)', still === 0, `${still} frames in 2.5 s`);
    const cases = {
      lens: () => window.__livingpakistan.setLens('density'),
      mood: () => window.__livingpakistan.setMood('night'),
      camera: () => { const s = window.__livingpakistan.stage; s.camera.position.x += 40; },
      quality: () => window.__livingpakistan.quality.setMode('high', { persist: false }),
      'back to low': () => window.__livingpakistan.quality.setMode('low', { persist: false }),
      highlight: () => window.__livingpakistan.select({ district: 10 }),
      relief: () => window.__livingpakistan.setRelief(20),
    };
    for (const [k, fn] of Object.entries(cases)) {
      const n = await drawsAfter(page, fn, 900);
      check(`F2 a ${k} change draws a frame`, n >= 1, `${n} frames`);
      await page.waitForTimeout(800);
    }
    const tour = await drawsAfter(page, () => window.__livingpakistan.tours.run(0), 2500);
    check('F2 a tour step draws frames', tour >= 1, `${tour} frames`);
    await page.evaluate(() => window.__livingpakistan.tours.stop(false));
    check('no page errors (desktop low)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- labels: declutter shows a handful, none overlapping (b7b8d2b: all 47 showed at once)
  {
    const { ctx, page } = await open(browser, { query: 'quality=high' });
    await page.evaluate(() => window.__livingpakistan.home(true));
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => [...document.querySelectorAll('.labels-layer .banner, .labels-layer .wlabel')]
      .filter((n) => n.offsetParent !== null && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).opacity !== '0' && n.parentElement.style.display !== 'none')
      .map((n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom, n.className]; }));
    const overlaps = []; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const [a, b] = [r[i], r[j]]; if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) overlaps.push([i, j]); }
    const banners = r.filter((x) => /banner/.test(x[4])).length;
    check('labels: home view shows a decluttered handful of city banners', banners >= 3 && banners <= 20, `${banners} banners`);
    check('labels: no two visible labels overlap', overlaps.length === 0, `${overlaps.length} overlapping pairs`);
    // the tour badge is a phone thing: never shown on desktop, even mid-tour
    await page.evaluate(() => window.__livingpakistan.tours.run(0)); await page.waitForTimeout(800);
    const chipDesk = await page.evaluate(() => getComputedStyle(document.querySelector('.tc-chip')).display);
    check('T6 desktop: no tour badge during a tour', chipDesk === 'none', chipDesk);
    await page.evaluate(() => window.__livingpakistan.tours.stop(false));
    await ctx.close();
  }

  // ---- phone: badge only while touring; tap vs hold; map taps during a tour; pinch lifts; labels on screen
  {
    const { ctx, page, errors } = await open(browser, { mobile: true });
    const cdp = await ctx.newCDPSession(page);
    const chip = () => page.evaluate(() => ({ display: getComputedStyle(document.querySelector('.tc-chip')).display, state: window.__livingpakistan.tours.chip.state }));
    check('T6 phone: no badge before a tour', (await chip()).display === 'none');
    await page.evaluate(() => window.__livingpakistan.tours.run(0)); await page.waitForTimeout(1500);
    check('T6 phone: badge shown during a tour', (await chip()).display !== 'none');
    const box = await page.evaluate(() => { const b = document.querySelector('.tc-hold').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    const touch = async (type, pts, timestamp) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })), ...(timestamp ? { timestamp } : {}) });
    // a quick tap pins the card open (b899406); the events carry their own timestamps, as on a phone,
    // so a busy main thread cannot turn the tap into a hold
    const ts = Date.now() / 1000;
    await Promise.all([touch('touchStart', [[box.x, box.y]], ts), touch('touchEnd', [], ts + 0.08)]); await page.waitForTimeout(600);
    check('tour badge: a quick tap pins the card', (await chip()).state === 'pinned', (await chip()).state);
    await page.evaluate(() => window.__livingpakistan.tours.chip.close());
    // press and hold peeks; letting go folds it back
    await touch('touchStart', [[box.x, box.y]]); await page.waitForTimeout(650);
    const held = (await chip()).state;
    await touch('touchEnd', []); await page.waitForTimeout(400);
    check('tour badge: press-and-hold peeks, release folds it back', held === 'peek' && (await chip()).state === 'closed', `${held} → ${(await chip()).state}`);
    // M-02: a map tap during a phone tour selects nothing
    await touch('touchStart', [[200, 600]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(500);
    check('M-02 a map tap during a phone tour selects nothing', await page.evaluate(() => window.__livingpakistan.selection == null));
    await page.evaluate(() => window.__livingpakistan.tours.stop(true, { keepCamera: true })); await page.waitForTimeout(800);
    check('T6 phone: badge gone after the tour', (await chip()).display === 'none');
    // b633af2: lifting the fingers of a pinch is not a tap
    await page.evaluate(() => window.__livingpakistan.select(null));
    await touch('touchStart', [[180, 420]]); await touch('touchMove', [[180, 420], [230, 470]]);
    await touch('touchMove', [[175, 415], [240, 480]]); await touch('touchEnd', [[175, 415]]); await touch('touchEnd', []);
    await page.waitForTimeout(500);
    check('pinch: lifting the fingers does not select', await page.evaluate(() => window.__livingpakistan.selection == null));
    // a real tap still selects
    const t2 = Date.now() / 1000;
    await Promise.all([touch('touchStart', [[195, 430]], t2), touch('touchEnd', [], t2 + 0.06)]); await page.waitForTimeout(600);
    check('tap: a one-finger tap on the map selects', await page.evaluate(() => window.__livingpakistan.selection != null));
    await page.evaluate(() => window.__livingpakistan.select(null)); await page.waitForTimeout(600);
    // M-12: on phones every visible label is fully on screen
    const off = await page.evaluate(() => [...document.querySelectorAll('.labels-layer .banner, .labels-layer .wlabel')]
      .filter((n) => n.offsetParent !== null && n.parentElement.style.display !== 'none' && getComputedStyle(n).visibility !== 'hidden')
      .map((n) => n.getBoundingClientRect()).filter((b) => b.left < 3 || b.top < 3 || b.right > innerWidth - 3 || b.bottom > innerHeight - 3).length);
    check('M-12 phone: no visible label is cut off by the screen edge', off === 0, `${off} off-screen`);
    check('no page errors (phone)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} catch (e) {
  check('harness', false, e.stack);
} finally {
  await browser?.close();
  srv.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} e2e checks passed`);
process.exitCode = failed.length ? 1 : 0;
