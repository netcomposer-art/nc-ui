// Dark theme: tokens.json `dark` → the dark CSS blocks, themes.dark in JS, and src/theme.js.
// nc-ui was created by Peter Semmelhack (https://psem.me/). MIT License.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, compile, darkSource } from '../scripts/build-tokens.mjs';
import { themes, semantic } from '../dist/tokens.js';
import { contrastRatio, hexToOklab, velocityFill, VELOCITY_RAMPS, VELOCITY_RAMP } from '../src/color.js';
import { isGreen, rgbOf } from '../scripts/lint-ui.mjs';
import { installDom } from './helpers/dom.mjs';

const src = load(new URL('../tokens/tokens.json', import.meta.url));
const css = readFileSync(new URL('../dist/tokens.css', import.meta.url), 'utf8');
const d = themes.dark.semantic, dc = themes.dark.component, dk = themes.dark.color;

test('the dark CSS: an explicit choice and the system setting (unless light was chosen), colours only', () => {
  assert.match(css, /:root\[data-nc-theme="dark"\] \{\n  color-scheme: dark;/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\n  :root:not\(\[data-nc-theme="light"\]\) \{\n    color-scheme: dark;/);
  const block = css.slice(css.indexOf(':root[data-nc-theme="dark"]'), css.indexOf('@media (prefers-color-scheme: dark)'));
  const props = [...block.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]);
  assert.ok(props.length > 40);
  for (const p of props) assert.match(p, /^--nc-ui-(color-|legacy-|toast-|dialog-|fill-|eq-curve$|eq-fill$|meter-fill$)|^--nc-synth-key-/, p);
  // Both blocks carry the same declarations.
  const media = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
  for (const p of props) assert.ok(media.includes(`${p}:`), p);
});

test('light values are untouched; dark resolves through the same refs', () => {
  assert.equal(semantic['surface-page'], '#F5F5F5');
  assert.equal(semantic.accent, '#003153');
  assert.equal(themes.light.semantic, semantic);
  assert.equal(d['surface-page'], dk.paper);
  assert.equal(d['module-bg-adjacent-1'], dk['shade-1']);
  assert.equal(dc.rhythm['velocity-max'], dk.accent);
  assert.equal(d['label-on-fill-dark'], '#242424', 'the label on a bright Surprise fill stays dark');
  assert.equal(d['label-on-fill-light'], '#FFFFFF');
  assert.equal(d['instrument-astrid'], semantic['instrument-astrid'], 'ASTRID: one value');
  // Peter, 2026-11-06: light and dark per accent.
  for (const [n, light, dark] of [
    ['instrument-petra', '#0A94D6', '#5AC4F7'],
    ['instrument-olive', '#8A9230', '#9CA536'],
    ['instrument-lucy', '#9B30FF', '#B566FF'],
    ['instrument-nyx', '#BF8001', '#FEAA02'],
  ]) {
    assert.equal(semantic[n], light, `${n} light`);
    assert.equal(d[n], dark, `${n} dark`);
  }
  assert.equal(d['instrument-calliope'], '#FD7CBD', 'CALLIOPE: #FD7CBD in dark, #FC409F in light (Peter, 2026-11-06)');
  assert.equal(semantic['instrument-calliope'], '#FC409F');
});

test('a dark entry must name a light token', () => {
  const bad = structuredClone(src);
  bad.dark.base.color['no-such'] = { value: '#123456' };
  assert.throws(() => darkSource(bad), /no light token/);
  assert.equal(compile(src).dark.semantic.get('text').value, dk.ink);
});

test('no green in the dark set', () => {
  for (const [k, v] of Object.entries(dk)) {
    if (k === 'olive-green') continue;
    const rgb = rgbOf(v);
    if (rgb) assert.ok(!isGreen(rgb), `${k} ${v}`);
  }
});

// [foreground, background, minimum, why]
const PAIRS = [
  ['text', 'surface-page', 7, 'body text'],
  ['text', 'module-bg-stack-4', 7, 'text on the lightest card'],
  ...[1, 2, 3, 4].map((n) => ['text', `module-bg-adjacent-${n}`, 7, 'text on a module']),
  ...[1, 2, 3].map((n) => ['text', `module-bg-stack-${n}`, 7, 'text in the stack']),
  ['text', 'surface-raised', 7, 'text on a raised surface (hover, filled slot)'],
  // The Studio's FX cards sit on modules 02-04 and inherit the console's stack-1 sub text.
  ...[2, 3, 4].map((n) => ['module-sub-stack-1', `module-bg-adjacent-${n}`, 4.5, 'secondary text on a console FX card']),
  ['text-sub', 'surface-page', 4.5, 'secondary text'],
  ['brand-ink', 'surface-page', 7, 'the TRIKI wordmark (Peter, 2026-11-23)'],
  ...[1, 2, 3, 4].map((n) => ['text-sub', `module-bg-adjacent-${n}`, 4.5, 'secondary text on a module']),
  ['text-sub', 'accent-tint', 4.5, 'secondary text on the selected row'],
  ...[1, 2, 3, 4].map((n) => [`module-sub-stack-${n}`, `module-bg-stack-${n}`, 4.5, 'secondary text in the stack']),
  ['accent', 'surface-page', 4.5, 'accent text'],
  ['accent', 'module-bg-adjacent-4', 4.5, 'accent text on the lightest module'],
  ['on-accent', 'accent', 4.5, 'label on an accent fill (Play)'],
  ['slot-active-ink', 'slot-active-bg', 4.5, 'active slot'],
  ['danger', 'surface-page', 4.5, 'danger text'],
  ['on-danger', 'danger', 4.5, 'label on a danger fill'],
  ['warning-text', 'surface-page', 4.5, 'warning text'],
  ['toast-text', 'toast-bg', 4.5, 'toast'],
  ['toast-action', 'toast-bg', 4.5, 'toast Undo'],
  ['instrument-astrid', 'page-head-bg', 4.5, 'ASTRID title'],
  ['instrument-petra', 'page-head-bg', 4.5, 'PETRA title'],
  ['instrument-olive', 'page-head-bg', 4.5, 'OLIVE title'],
  ['instrument-lucy', 'page-head-bg', 4.5, 'LUCY title (lighter purple in dark)'],
  ['instrument-nyx', 'page-head-bg', 4.5, 'NYX title'],
  ['instrument-astrid', 'surface-page', 3, 'ASTRID marks on the page'],
  ['instrument-calliope', 'page-head-bg', 4.5, 'CALLIOPE title'],
  ['instrument-calliope', 'surface-page', 3, 'CALLIOPE active pad edge, tab and chip dot'],
  ['instrument-aria', 'page-head-bg', 4.5, 'ARIA title'],
  ['instrument-aria', 'surface-page', 3, 'ARIA live marks, tab and chip dot'],
  ['instrument-vane', 'page-head-bg', 4.5, 'VANE title'],
  ['instrument-vane', 'surface-page', 3, 'VANE bar lines, Level, tab dot'],
  ['strip-hacks-text', 'module-bg-stack-1', 3, 'Hacks label (3:1 by request, as in light)'],
  ['fader-cap', 'strip-bg', 3, 'fader cap'],
  ['fader-cap-master', 'strip-bg', 3, 'master fader cap'],
  ['meter-fill', 'meter-track', 3, 'meter'],
  ['slider-progress', 'slider-track', 3, 'slider'],
  ['slider-thumb', 'surface-page', 3, 'slider thumb'],
  ['focus-ring', 'surface-page', 3, 'focus ring'],
  ['playhead', 'surface-page', 3, 'playhead'],
  ['filter-lowpass', 'surface-page', 3, 'filter curve'],
  ['filter-highpass', 'surface-page', 3, 'filter curve'],
  ['filter-bandpass', 'surface-page', 3, 'filter curve'],
];

test('dark contrast: every text pair clears 4.5:1, every UI part 3:1', () => {
  const rows = [];
  for (const [fg, bg, min, why] of PAIRS) {
    const r = contrastRatio(d[fg], d[bg]);
    rows.push(`${fg} ${d[fg]} on ${bg} ${d[bg]}: ${r.toFixed(2)}:1 (min ${min}, ${why})`);
    assert.ok(r >= min, rows.at(-1));
  }
  const step = [dc.rhythm['step-cell-ink'], dc.rhythm['step-cell-on']];
  assert.ok(contrastRatio(...step) >= 4.5, `step mark ${step}`);
  assert.ok(contrastRatio(dc.rhythm['step-cell-on'], dc.rhythm['step-cell-accent']) >= 2, 'filled vs accented pad');
  if (process.env.NC_CONTRAST) console.log(rows.join('\n'));
});

test('dividers stay subtle on the page, and no track disappears on a module', () => {
  // 2026-11-01: the modules step 9 a shade, so the hairline (also the slider and meter track) sits above module 04.
  const r = contrastRatio(d.divider, d['surface-page']);
  assert.ok(r > 1.2 && r < 2.2, `divider ${r}`);
  for (const n of [1, 2, 3, 4]) {
    const bg = d[`module-bg-adjacent-${n}`];
    for (const k of ['divider', 'slider-track', 'meter-track', 'eq-grid'])
      assert.ok(contrastRatio(d[k], bg) >= 1.2, `${k} ${d[k]} on module ${n} ${bg}`);
    assert.ok(contrastRatio(d['surface-raised'], bg) >= 1.15, `surface-raised on module ${n}`);
    assert.ok(contrastRatio(d['eq-graph-bg'], bg) >= 1.15, `EQ graph plot on module ${n}`);
  }
  // Console strips (modules 01 and 02): M and S outlines read the same on both shades, in light and dark.
  for (const t of [semantic, d])
    for (const bg of ['strip-bg', 'strip-alt-bg'])
      assert.ok(contrastRatio(t['strip-divider'], t[bg]) >= 1.08, `strip-divider ${t['strip-divider']} on ${bg} ${t[bg]}`);
  // FX cards in the console (modules 02-04) keep the console's stack-1 hairline and track.
  for (const n of [2, 3, 4])
    assert.ok(contrastRatio(d['module-div-stack-1'], d[`module-bg-adjacent-${n}`]) >= 1.15, `fx card track on module ${n}`);
});

// Peter, 2026-11-01: 5 levels a module read as "a solid wall of black". Each module now sits a clear step
// (OKLab lightness) above the one before it, and module 01 a clear step above the page; the stack too.
const L = (hex) => hexToOklab(hex)[0];
test('dark modules: each module a clear step lighter than the last, the first clear of the page', () => {
  const ramp = ['surface-page', 1, 2, 3, 4].map((n) => (typeof n === 'number' ? d[`module-bg-adjacent-${n}`] : d[n]));
  for (let i = 1; i < ramp.length; i++) {
    const dl = L(ramp[i]) - L(ramp[i - 1]);
    assert.ok(dl >= 0.03, `step ${i}: ${ramp[i - 1]} -> ${ramp[i]} is ${dl.toFixed(4)} (min 0.03)`);
    assert.ok(dl <= 0.05, `step ${i}: ${dl.toFixed(4)} is stripy (max 0.05)`);
  }
  // Neutrals: no hue in the module greys.
  for (const c of ramp.slice(1)) assert.ok(Math.hypot(...hexToOklab(c).slice(1)) < 0.01, `${c} is not neutral`);
  // The Hacks panel sits below the page; its cards climb apart from each other.
  const stack = [1, 2, 3, 4].map((n) => d[`module-bg-stack-${n}`]);
  assert.ok(L(d['surface-page']) - L(stack[0]) >= 0.015, 'the Hacks panel is darker than the page');
  for (let i = 1; i < stack.length; i++) assert.ok(L(stack[i]) - L(stack[i - 1]) >= 0.04, `hack card ${i}`);
  // Console strips alternate a clear step, not more.
  const s = L(d['strip-alt-bg']) - L(d['strip-bg']);
  assert.ok(s >= 0.03 && s <= 0.05, `strip alternation ${s}`);
});

test('velocity: the dark ramp keeps its mark at 4.5:1 and climbs away from the page', () => {
  assert.deepEqual({ min: VELOCITY_RAMPS.light.min, max: VELOCITY_RAMPS.light.max }, VELOCITY_RAMP);
  let last = 0;
  for (let v = 0.05; v <= 1.0001; v += 0.05) {
    const f = velocityFill(v, VELOCITY_RAMPS.dark);
    assert.equal(f.ink, dc.rhythm['step-cell-ink']);
    assert.ok(contrastRatio(f.fill, f.ink) >= 4.5, `${v} ${f.fill}`);
    const away = contrastRatio(f.fill, d['surface-page']);
    assert.ok(away >= last - 1e-9, `louder is brighter at ${v}`);
    last = away;
  }
});

test('theme.js: applyTheme, currentTheme, onThemeChange, followHostTheme', async () => {
  const { window, document } = installDom();
  let dark = false; const listeners = new Set();
  window.matchMedia = () => ({ get matches() { return dark; }, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f) });
  const t = await import('../src/theme.js');
  assert.equal(t.themeChoice(document), 'system');
  assert.equal(t.currentTheme(document), 'light');
  const seen = [];
  const off = t.onThemeChange((x) => seen.push(x), document);
  let evt = null;
  document.addEventListener(t.THEME_EVENT, (e) => { evt = e.detail; });
  assert.equal(t.applyTheme('dark', document), 'dark');
  assert.equal(document.documentElement.getAttribute('data-nc-theme'), 'dark');
  assert.deepEqual(evt, { choice: 'dark', theme: 'dark' });
  t.applyTheme('system', document);
  assert.equal(document.documentElement.hasAttribute('data-nc-theme'), false);
  dark = true; for (const f of listeners) f();
  assert.equal(t.currentTheme(document), 'dark');
  t.applyTheme('light', document);
  assert.equal(t.currentTheme(document), 'light');
  t.applyTheme('bogus', document);
  assert.equal(t.themeChoice(document), 'system');
  off();
  assert.deepEqual(seen, ['dark', 'light', 'dark', 'light', 'dark']);
  assert.equal(listeners.size, 0);
  assert.equal(t.themeTokens('dark'), themes.dark);
  assert.equal(t.themeTokens('nope'), themes.light);
  assert.equal(t.STUDIO_THEME_KEY, 'netcomposer.studio.theme.v1');
  // An iframe takes the host's choice; a page on its own has no host.
  const host = installDom().document; host.documentElement.setAttribute('data-nc-theme', 'dark');
  const inner = installDom();
  assert.equal(t.followHostTheme({ frameElement: { ownerDocument: host }, document: inner.document }), 'dark');
  assert.equal(inner.document.documentElement.getAttribute('data-nc-theme'), 'dark');
  assert.equal(t.followHostTheme({ frameElement: null, document: inner.document }), null);
});

test('step cells: the velocity fill is the theme\'s ramp, and a theme change repaints them', async () => {
  const { window, document } = installDom();
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const { renderControl } = await import('../src/primitives/controls.js');
  const { applyTheme } = await import('../src/theme.js');
  const control = {
    type: 'stepGrid', id: 'grid', selectedRow: 'kick', playhead: -1,
    rows: [{ id: 'kick', label: 'Kick', length: 2, steps: [{ on: true, velocity: 0.5 }, { on: false }] }],
  };
  const node = renderControl(control, () => control);
  document.body.append(node);
  const cell = node.querySelector('[data-nc-step="kick:0"]');
  const fill = () => cell.style.getPropertyValue('--nc-ui-velocity-fill');
  assert.equal(fill(), velocityFill(0.5).fill, 'light ramp');
  assert.equal(cell.getAttribute('data-nc-velocity'), '0.5');
  applyTheme('dark', document);
  await new Promise((r) => setTimeout(r, 0)); // the MutationObserver
  assert.equal(fill(), velocityFill(0.5, VELOCITY_RAMPS.dark).fill, 'dark ramp after the change');
  applyTheme('light', document);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fill(), velocityFill(0.5).fill, 'light again');
  assert.equal(node.querySelector('[data-nc-step="kick:1"]').hasAttribute('data-nc-velocity'), false);
});
