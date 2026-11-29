// What a frame costs, part by part: loads a build, then times synchronous renders (render + a
// 1-pixel readback, so the GPU — SwiftShader here — has really finished) with each scene part
// hidden in turn. Deterministic and far less noisy than rAF intervals.
//
//   node scripts/perf/render-cost.mjs [--dist dist] [--port 4320] [--query quality=low] [--w 1440 --h 900]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DIST = path.resolve(ROOT, opt('dist', 'dist')), PORT = +opt('port', 4320), QUERY = opt('query', 'quality=low');
const W = +opt('w', 1440), H = +opt('h', 900), N = +opt('n', 20);
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const GA = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net/;

const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
try {
  for (let i = 0; ; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} if (i > 100) throw new Error('no server'); await new Promise((r) => setTimeout(r, 200)); }
  const browser = await chromium.launch({ args: GL_ARGS });
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => { try { localStorage.setItem('livingpakistan.welcome.v1', '1'); } catch {} });
  await ctx.route(GA, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/?${QUERY}#bench`);
  await page.waitForFunction(() => window.__livingpakistan_ready, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const out = await page.evaluate((N) => {
    const a = window.__livingpakistan, st = a.stage, gl = st.renderer.getContext(), px = new Uint8Array(4);
    document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
    const frame = () => { const t = performance.now(); st.composer.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    const median = () => { frame(); frame(); const ts = []; for (let i = 0; i < N; i++) ts.push(frame()); ts.sort((x, y) => x - y); return +ts[ts.length >> 1].toFixed(2); };
    const views = {
      home: () => a.home(true),
      lahore: () => { const s = a.sites.sites.find((x) => x.name === 'Lahore'), p = a.sites.worldPos(s); st.controls.target.set(p.x, 0, p.z); st.camera.position.set(p.x + 200, 420, p.z + 300); },
    };
    const parts = {
      board: [a.board.mesh], peaks: [a.board.peaks], water: [a.water.mesh].filter(Boolean), sky: [a.sky?.mesh || a.sky].filter((o) => o?.isObject3D),
      void: [a.voidPlane?.mesh].filter(Boolean), sites: [a.sites.group], lines: [a.lines.group].filter(Boolean), borders: [a.borders.group],
    };
    const res = { tier: a.quality.tier, pixelRatio: st.renderer.getPixelRatio(), views: {} };
    for (const [v, go] of Object.entries(views)) {
      go(); st.controls.update(); st.camera.updateMatrixWorld();
      const r = { all: median() }; st.renderer.info.reset(); st.composer.render(); r.calls = st.renderer.info.render.calls; r.triangles = st.renderer.info.render.triangles;
      for (const [k, objs] of Object.entries(parts)) {
        if (!objs.length) continue;
        const was = objs.map((o) => o.visible); objs.forEach((o) => { o.visible = false; });
        r[`without ${k}`] = median();
        objs.forEach((o, i) => { o.visible = was[i]; });
      }
      res.views[v] = r;
    }
    return res;
  }, N);
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
} finally { srv.kill(); }
