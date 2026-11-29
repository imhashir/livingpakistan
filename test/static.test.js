// Static checks over the shipped sources: properties of the CSS, HTML and data that past fixes rely on.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.js';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const cssFiles = ['web/src/style.css', 'web/src/ui/panels.css', 'web/src/ui/mobile.css', 'web/src/ui/tourchip.css'];

/** [selector, enclosing @-rule preludes] for every style rule in a stylesheet (comments stripped). */
function rules(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [], stack = [];
  let buf = '';
  for (const ch of css) {
    if (ch === '{') { const head = buf.trim(); buf = ''; stack.push(head); if (!head.startsWith('@')) out.push([head, stack.slice(0, -1).filter((h) => h.startsWith('@'))]); }
    else if (ch === '}') { stack.pop(); buf = ''; }
    else if (ch === ';') buf = ''; // a declaration or a statement at-rule ended
    else buf += ch;
  }
  return out;
}

describe('CSS', () => {
  it('every :hover rule sits inside @media (hover: hover), so touch screens get no sticky hover (M-22)', () => {
    const bad = []; let n = 0;
    for (const f of cssFiles) for (const [sel, at] of rules(read(f))) {
      if (!/:hover/.test(sel)) continue;
      n++;
      if (!at.some((a) => /@media[^{]*\(hover:\s*hover\)/.test(a))) bad.push(`${f}: ${sel}`);
    }
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThan(20); // the scanner does see them
  });

  it('the phone tour badge is hidden unless the phone layout is on and a tour is playing', () => {
    const r = rules(read('web/src/ui/tourchip.css'));
    const shows = r.filter(([sel]) => /\.tc-chip(:not\(\.hidden\))?\s*$/.test(sel.split(',').at(-1).trim()) || /^\.tc-chip$/.test(sel));
    expect(shows.find(([sel]) => sel === '.tc-chip')).toBeTruthy(); // the hiding default
    const css = read('web/src/ui/tourchip.css').replace(/\/\*[\s\S]*?\*\//g, '');
    // any rule that gives .tc-chip a display is scoped to body.mobile.touring
    for (const m of css.matchAll(/([^{}]*\.tc-chip[^{}]*)\{([^}]*)\}/g)) {
      if (!/display\s*:/.test(m[2]) || m[1].trim() === '.tc-chip') continue;
      for (const sel of m[1].split(',')) if (/\.tc-chip(:not\(\.hidden\))?\s*$/.test(sel.trim())) expect(sel).toMatch(/body\.mobile\.touring/);
    }
  });
});

describe('HTML and app metadata (M-25)', () => {
  const html = read('web/index.html');
  it('has a dark theme colour, a manifest and an apple-touch-icon that exist', () => {
    expect(html).toMatch(/<meta name="theme-color" content="#07090d"/);
    const man = html.match(/rel="manifest" href="\.\/([^"]+)"/)[1], icon = html.match(/rel="apple-touch-icon" href="\.\/([^"]+)"/)[1];
    expect(fs.existsSync(path.join(ROOT, 'web/public', man))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'web/public', icon))).toBe(true);
    const m = JSON.parse(read(`web/public/${man}`));
    for (const i of m.icons) expect(fs.existsSync(path.join(ROOT, 'web/public', i.src))).toBe(true);
    expect(m.theme_color).toBe('#07090d');
  });
  it('the viewport lets the keyboard resize the page (M-06) and stays zoomable', () => {
    const vp = html.match(/<meta name="viewport" content="([^"]+)"/)[1];
    expect(vp).toMatch(/interactive-widget=resizes-content/);
    expect(vp).not.toMatch(/user-scalable=no|maximum-scale=1\b/);
  });
});

describe('rename (0cc5838)', () => {
  it('the old project name is gone from everything that ships', () => {
    const files = ['web/index.html', ...fs.readdirSync(path.join(ROOT, 'web/public/data')).map((f) => `web/public/data/${f}`)];
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    for (const f of [...files, ...walk('web/src')]) expect(read(f), f).not.toMatch(/pakciv/i);
  });
});
