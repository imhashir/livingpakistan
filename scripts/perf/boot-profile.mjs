// Where boot time goes: CPU-profiles page load (unminified build, so names survive) and reports
// inclusive time for the app's boot steps — every constructor App.init runs, the data load, the
// first frames — plus self time by category.
//
//   node scripts/perf/boot-profile.mjs [--root .] [--cpu 4] [--runs 3] [--port 4323] [--query quality=low]
import { chromium } from 'playwright';
import { spawn, execSync } from 'node:child_process';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const ROOT = path.resolve(opt('root', HERE)), CPU = +opt('cpu', 4), RUNS = +opt('runs', 3), PORT = +opt('port', 4323), QUERY = opt('query', 'quality=low');
const OUT = `/tmp/lp-bootprof-${path.basename(ROOT)}`;
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const GA = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net/;
// boot steps by function name, as written in web/src
const STEPS = ['loadAll', 'Stage', 'Board', 'createWater', 'createSky', 'createVoid', 'Lighting', 'QualityController', 'init', 'Borders', 'Lines', 'Sites', 'LensEngine', 'apply',
  'buildHud', 'Inspector', 'Search', 'Almanac', 'Explorer', 'Duel', 'Tours', 'EraMachine', 'FloodPlayer', 'Surprise', 'Guide', 'MobileUI', 'Outline', 'setMood', 'home', 'compileAsync', 'instrument', 'start', 'render', 'updateLabels'];

execSync(`npx vite build --minify false --outDir ${OUT} --emptyOutDir --logLevel warn`, { cwd: ROOT, stdio: 'ignore' });
const srv = spawn(process.execPath, [path.join(HERE, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', OUT, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });

function inclusive(prof) {
  const byId = new Map(prof.nodes.map((n) => [n.id, { ...n, self: 0 }]));
  for (let i = 0; i < prof.samples.length; i++) byId.get(prof.samples[i]).self += (prof.timeDeltas[i] || 0) / 1000;
  const parent = new Map(); for (const n of byId.values()) for (const c of n.children || []) parent.set(c, n.id);
  const incl = {}, self = {};
  for (const n of byId.values()) {
    const name = n.callFrame.functionName || '(anonymous)';
    self[name] = (self[name] || 0) + n.self;
    // credit this node's self time once to every distinct step name on its stack
    const seen = new Set();
    for (let id = n.id; id != null; id = parent.get(id)) { const f = byId.get(id).callFrame.functionName; if (STEPS.includes(f) && !seen.has(f)) { seen.add(f); incl[f] = (incl[f] || 0) + n.self; } }
  }
  const total = Object.values(self).reduce((a, b) => a + b, 0);
  return { total, incl, self };
}

try {
  for (let i = 0; ; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} if (i > 100) throw new Error('no server'); await new Promise((r) => setTimeout(r, 200)); }
  const browser = await chromium.launch({ args: GL_ARGS });
  const runs = [];
  for (let k = 0; k < RUNS; k++) {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('livingpakistan.welcome.v1', '1'); } catch {} });
    await ctx.route(GA, (r) => r.abort());
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await cdp.send('Profiler.start');
    await page.goto(`http://127.0.0.1:${PORT}/?${QUERY}#bench`);
    await page.waitForFunction(() => window.__livingpakistan_ready, null, { timeout: 240000, polling: 50 });
    const { profile } = await cdp.send('Profiler.stop');
    const marks = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, +m.startTime.toFixed(0)])));
    runs.push({ ...inclusive(profile), marks });
    await ctx.close();
  }
  await browser.close();
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return +s[s.length >> 1].toFixed(1); };
  const steps = Object.fromEntries(STEPS.map((s) => [s, med(runs.map((r) => r.incl[s] || 0))]).filter(([, v]) => v > 0));
  const selfTop = Object.entries(runs[0].self).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => [k, +v.toFixed(1)]);
  const marks = Object.fromEntries(Object.keys(runs[0].marks).map((k) => [k, med(runs.map((r) => r.marks[k] ?? NaN))]));
  console.log(JSON.stringify({ root: ROOT, cpuThrottle: CPU, runs: RUNS, profiledMs: med(runs.map((r) => r.total)), marks, inclusiveMs: steps, selfTop }, null, 1));
} finally { srv.kill(); }
