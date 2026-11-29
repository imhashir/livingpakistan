// Render quality tiers, how a device is placed in one, and the governor that moves it when the
// frame rate says the guess was wrong.
//
//   high       exactly what the site has always drawn: 4096² sun shadows, bloom, every shader effect,
//              ambient motion at full frame rate, up to 2× pixel ratio.
//   high-lite  auto only, the governor's first step down: high's resolution with medium's effects
//              (2048² shadows, no bloom, ambient at 30 fps). Effects go before sharpness.
//   medium     2048² shadows, bloom, ambient motion (water, rivers, pulses) at 30 fps, pixel ratio
//              capped at 1.5 (a retina laptop keeps most of its resolution; only a >4K target shrinks),
//              and 4× MSAA on the scene target so thin border lines and hex edges stay unbroken
//              below 2× (msaa applies only while the pixel ratio is under 2).
//   low        for TVs, cheap phones and software GL: no shadows, no bloom, simplified water / fog /
//              tile shaders, ambient motion still, one rendered pixel per CSS pixel.
//
// No tier renders below one CSS pixel (pixelRatioFor): under that the browser upscales the canvas
// and the hex edges and thin border lines go soft and blocky.
//
// The choice is ?quality=low|medium|auto|high, else what the user picked (localStorage), else auto.

export const TIERS = {
  high: { name: 'high', label: 'High', pixelRatioCap: 2, maxPixels: Infinity, shadows: true, shadowSize: 4096, bloom: true, ambientFps: Infinity, cheap: false, msaa: 0 },
  'high-lite': { name: 'high-lite', label: 'High, lighter effects', pixelRatioCap: 2, maxPixels: Infinity, shadows: true, shadowSize: 2048, bloom: false, ambientFps: 30, cheap: false, msaa: 0 },
  medium: { name: 'medium', label: 'Medium', pixelRatioCap: 1.5, maxPixels: 3840 * 2160, shadows: true, shadowSize: 2048, bloom: true, ambientFps: 30, cheap: false, msaa: 4 },
  low: { name: 'low', label: 'Low', pixelRatioCap: 1, maxPixels: Infinity, shadows: false, shadowSize: 0, bloom: false, ambientFps: 0, cheap: true, msaa: 0 },
};
/** The governor's ladder, cheapest first. */
export const LADDER = ['low', 'medium', 'high-lite', 'high'];
const KEY = 'livingpakistan.quality';
export const MODES = ['low', 'medium', 'auto', 'high'];

/**
 * The renderer pixel ratio for a tier on a `w`×`h` CSS viewport: the tier's cap, then its pixel
 * budget, then `scale`, and never below one CSS pixel (or the device's own ratio, if that is < 1).
 */
export function pixelRatioFor(q, dpr, w, h, scale = 1) {
  dpr = dpr || 1;
  let pr = Math.min(dpr, q.pixelRatioCap);
  if (w * h * pr * pr > q.maxPixels) pr = Math.sqrt(q.maxPixels / (w * h));
  return Math.max(Math.min(dpr, 1), pr * scale);
}

/** The mode asked for: URL beats the saved choice beats auto. */
export function requestedMode() {
  const q = new URLSearchParams(location.search).get('quality');
  if (MODES.includes(q)) return { mode: q, fromUrl: true };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  return { mode: MODES.includes(saved) ? saved : 'auto', fromUrl: false };
}

export function saveMode(mode) { try { if (mode === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode); } catch {} }

/** What the device says about itself, without drawing anything. */
export function probeDevice(gl) {
  const nav = navigator, ua = nav.userAgent || '';
  let gpu = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {}
  return {
    ua, gpu,
    memory: nav.deviceMemory ?? null, // GB, Chromium only; rounded down to 0.25 / 0.5 / 1 / 2 / 4 / 8
    cores: nav.hardwareConcurrency ?? null,
    tv: /SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|HbbTV|CrKey|\bAFT[A-Z]|Android TV|GoogleTV|AppleTV|Roku|VIDAA|Hisense|PhilipsTV|Opera TV|Viera|NETTV|Xbox|PlayStation|SamsungBrowser\/.*TV/i.test(ua),
    touch: matchMedia('(pointer: coarse)').matches,
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
}

/**
 * Place a device in a tier from what it reports. The governor corrects the guess afterwards, but
 * never below `floor`: only software GL and genuinely weak hardware may end up on low.
 */
export function guessTier(d) {
  const g = d.gpu;
  const software = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Microsoft Basic/i.test(g);
  // GPUs common in TVs, set-top boxes and entry phones
  const weak = /Mali-(400|450|T\d|G31|G51|G52|G57)|PowerVR|SGX|Adreno \(TM\) [2-5]\d\d|VideoCore|Vivante|GC\d{3,4}|Tegra 3|Tegra 4|Intel.*GMA|Mesa DRI Intel\(R\) HD/i.test(g);
  const integrated = /Intel\(R\) (HD|UHD) Graphics|Intel HD|Intel UHD|Mali-G(68|7[0-8])|Adreno \(TM\) 6[0-4]\d/i.test(g);
  // Apple silicon: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, …)" in Chrome, "Apple GPU" in Safari
  const apple = !software && /\bApple\b/.test(g);
  const reasons = [];
  let tier = 'high';
  const down = (t, why) => { if (LADDER.indexOf(t) < LADDER.indexOf(tier)) tier = t; reasons.push(why); };
  if (software) down('low', 'software GL');
  if (d.tv) down('low', 'TV browser');
  if (weak) down('low', 'entry-level GPU');
  if (d.memory != null && d.memory <= 2) down('low', `${d.memory} GB RAM`);
  if (d.maxTexture && d.maxTexture < 4096) down('low', 'small max texture');
  if (d.memory != null && d.memory <= 4) down('medium', `${d.memory} GB RAM`);
  if (d.cores != null && d.cores <= 4) down('medium', `${d.cores} cores`);
  if (integrated) down('medium', 'integrated GPU');
  if (apple && tier === 'low') { tier = 'medium'; reasons.push('Apple GPU: medium at least'); }
  const floor = tier === 'low' || (tier === 'medium' && !apple) ? 'low' : 'medium';
  return { tier, reasons, floor };
}

/**
 * Watches the frame rate while the picture is moving (camera input, flights, animations; idle
 * ambient frames say nothing about whether the map feels smooth) and steps along LADDER: down
 * when it can't keep up, up when it clearly can. A rung left for being slow is retried only after
 * a cool-down, which doubles each time that rung fails again.
 */
export const RETRY_MS = 60000, RETRY_MAX_MS = 10 * 60000;
export class Governor {
  constructor({ start, floor = 'low', onChange, now = () => performance.now() }) {
    this.tier = start; this.onChange = onChange; this.now = now;
    this.floor = LADDER.indexOf(floor) <= LADDER.indexOf(start) ? floor : start;
    this.samples = [];
    this.failed = new Map(); // rung → { until, cooldown }
    this.holdUntil = now() + 2500; // skip shader-compile hitches at boot
    this.enabled = true;
  }

  hold(ms = 2000) { this.holdUntil = this.now() + ms; this.samples.length = 0; }

  /** May the governor step up to `tier` now? */
  mayTry(tier) { const f = this.failed.get(tier); return !f || this.now() >= f.until; }

  /** One drawn frame, `ms` after the previous drawn frame; `moving` if something was in motion. */
  sample(ms, moving = true) {
    if (!this.enabled || !moving || document.hidden) return;
    const now = this.now();
    if (now < this.holdUntil) return;
    if (ms > 400) { this.samples.length = 0; return; } // a gap (tab switch, idle), not a slow frame
    this.samples.push(ms);
    if (this.samples.length < 45) return;
    const s = [...this.samples].sort((a, b) => a - b), med = s[s.length >> 1];
    const slow = med > 1000 / 24, fast = med < 1000 / 52;
    const i = LADDER.indexOf(this.tier);
    if (slow) {
      if (i > LADDER.indexOf(this.floor)) {
        const f = this.failed.get(this.tier), cooldown = f ? Math.min(f.cooldown * 2, RETRY_MAX_MS) : RETRY_MS;
        this.failed.set(this.tier, { until: now + cooldown, cooldown });
        this._set(LADDER[i - 1], `median ${med.toFixed(0)} ms`);
      } else this.samples.length = 0;
      return;
    }
    if (this.samples.length < 240) return; // ~4 s of smooth frames before stepping up
    const up = LADDER[i + 1];
    if (fast && up && this.mayTry(up)) this._set(up, this.failed.has(up) ? 'headroom, retry' : 'headroom');
    this.samples.length = 0;
  }

  _set(tier, why) {
    this.tier = tier; this.hold(2500);
    this.onChange(tier, why);
  }
}

/**
 * Owns the mode (low / auto / high), applies tiers to the stage and runs the governor in auto.
 * Listeners get (tierName, mode) whenever either changes, for the HUD control.
 */
export class QualityController {
  constructor(stage) {
    this.stage = stage;
    this.device = probeDevice(stage.renderer.getContext());
    this.guess = guessTier(this.device);
    const r = requestedMode();
    this.mode = stage.capture ? 'high' : r.mode;
    this.fromUrl = r.fromUrl;
    this.listeners = [];
    this.log = [];
    stage.onFrame = (ms, moving) => { if (this.mode === 'auto') this.governor?.sample(ms, moving); };
  }

  get tier() { return this.stage.tier.name; }

  onChange(fn) { this.listeners.push(fn); }

  /** Apply the requested mode. Called once at boot, then by the HUD control. */
  setMode(mode, { persist = true } = {}) {
    if (!MODES.includes(mode)) mode = 'auto';
    this.mode = mode;
    if (persist) saveMode(mode);
    const tier = mode === 'auto' ? this.guess.tier : mode;
    this.governor = mode === 'auto' ? new Governor({ start: tier, floor: this.guess.floor, onChange: (t, why) => this._apply(t, why) }) : null;
    this._apply(tier, mode === 'auto' ? `auto: ${this.guess.reasons.join(', ') || 'capable device'}` : 'chosen');
  }

  _apply(tier, why) {
    this.log.push({ at: Math.round(performance.now()), tier, why });
    this.stage.setQuality(tier);
    for (const fn of this.listeners) fn(this.tier, this.mode);
  }
}
