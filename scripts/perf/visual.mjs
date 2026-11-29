// Before/after screenshots for visual regression: serves two builds, drives both with the app's
// deterministic capture mode (?capture=1: high tier, virtual clock stepped frame by frame), shoots
// the same views at 1440×900 and 390×844, and writes per-view side-by-sides plus a pixel diff.
//
//   node scripts/perf/visual.mjs --a /tmp/lp-main/dist --b dist [--out previews] [--prefix slim]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const A = path.resolve(ROOT, opt('a', '/tmp/lp-main/dist')), B = path.resolve(ROOT, opt('b', 'dist'));
const OUT = path.resolve(ROOT, opt('out', 'previews')), PREFIX = opt('prefix', 'slim'), PORT = +opt('port', 4340);
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const GA = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net/;

const VIEWS = {
  home: () => {},
  terrain: (a) => a.setLens('terrain'),
  nightlights: (a) => a.setMood('night'),
  tour: (a) => { a.tours.run(0); a.tours.togglePause(); }, // paused, so the progress bar holds still
  inspector: (a) => { const i = a.districts.findIndex((d) => d.name === 'Lahore'); a.select({ district: i }); a.flyToDistrict(i); },
};
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

function serve(dir, port) {
  const p = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dir, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
  return p;
}
async function ready(port) { for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 200)); } throw new Error(`no server on ${port}`); }

async function shoot(browser, port, dev, view, file) {
  const ctx = await browser.newContext(DEVICES[dev]);
  await ctx.addInitScript(() => { try { localStorage.setItem('livingpakistan.welcome.v1', 'seen'); } catch {} });
  await ctx.route(GA, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${port}/?capture=1&quality=high`);
  await page.waitForFunction(() => window.__livingpakistan_ready, null, { timeout: 180000 });
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
  await page.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden')));
  await page.evaluate(`(${VIEWS[view].toString()})(window.__livingpakistan)`);
  await page.waitForTimeout(2200); // the top-bar counters run on real time
  for (let i = 0; i < 110; i++) await page.evaluate(() => window.__livingpakistan_step(1 / 30, false));
  await page.evaluate(() => window.__livingpakistan_step(1 / 30, true));
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__livingpakistan_step(1 / 30, true));
  await page.screenshot({ path: file });
  await ctx.close();
}

// side-by-side (before | after | changed pixels in magenta) and the share of pixels that differ
async function compare(browser, fa, fb, out) {
  const page = await browser.newPage();
  const res = await page.evaluate(async ([da, db]) => {
    const load = (src) => new Promise((r) => { const im = new Image(); im.onload = () => r(im); im.src = src; });
    const [ia, ib] = await Promise.all([load(da), load(db)]);
    const w = ia.width, h = ia.height, c = document.createElement('canvas'); c.width = w * 3 + 40; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, c.width, h);
    g.drawImage(ia, 0, 0); g.drawImage(ib, w + 20, 0);
    const read = (im) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const x = t.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const pa = read(ia), pb = read(ib), d = g.createImageData(w, h);
    let changed = 0, maxd = 0;
    for (let i = 0; i < pa.length; i += 4) {
      const m = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]));
      maxd = Math.max(maxd, m);
      const v = (pa[i] + pa[i + 1] + pa[i + 2]) / 9;
      if (m > 8) { changed++; d.data[i] = 255; d.data[i + 1] = 0; d.data[i + 2] = 255; } else { d.data[i] = d.data[i + 1] = d.data[i + 2] = v; }
      d.data[i + 3] = 255;
    }
    g.putImageData(d, 2 * w + 40, 0);
    return { changedPct: +(100 * changed / (w * h)).toFixed(3), maxChannelDiff: maxd, png: c.toDataURL('image/png') };
  }, [fa, fb].map((f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64')));
  fs.writeFileSync(out, Buffer.from(res.png.split(',')[1], 'base64'));
  await page.close();
  return { changedPct: res.changedPct, maxChannelDiff: res.maxChannelDiff };
}

const sa = serve(A, PORT), sb = serve(B, PORT + 1);
const report = {};
try {
  await ready(PORT); await ready(PORT + 1);
  const browser = await chromium.launch({ args: GL_ARGS });
  fs.mkdirSync(OUT, { recursive: true });
  for (const dev of Object.keys(DEVICES)) for (const view of Object.keys(VIEWS)) {
    const fa = path.join(OUT, `${PREFIX}-before-${dev}-${view}.png`), fb = path.join(OUT, `${PREFIX}-after-${dev}-${view}.png`);
    await shoot(browser, PORT, dev, view, fa);
    await shoot(browser, PORT + 1, dev, view, fb);
    report[`${dev}-${view}`] = await compare(browser, fa, fb, path.join(OUT, `${PREFIX}-compare-${dev}-${view}.png`));
    console.log(dev, view, JSON.stringify(report[`${dev}-${view}`]));
  }
  await browser.close();
} finally { sa.kill(); sb.kill(); }
fs.writeFileSync(path.join(ROOT, 'logs', `${PREFIX}-visual.json`), JSON.stringify(report, null, 1));
