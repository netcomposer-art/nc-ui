import assert from "node:assert/strict";
import { test } from "node:test";
import { click, installDom } from "./helpers/dom.mjs";

const { document } = installDom();
const { createFader, faderHandle } = await import("../src/primitives/fader.js");
const { createMeter, meterHandle, cssSeconds } = await import("../src/primitives/meter.js");
const { stripMeter } = await import("../src/primitives/controls.js");
const { defineModule } = await import("../src/module/define-module.js");
const { kitCss } = await import("../src/primitives/kit.js");

const css = kitCss();
function rule(selector) {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `rule ${selector}`);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}
const key = (el, k, shiftKey = false) => {
  const e = new Event("keydown", { bubbles: true });
  Object.assign(e, { key: k, shiftKey });
  el.dispatchEvent(e);
};

test("createFader: a vertical slider (role, orientation, value text) moved by keys, reset by double-click", () => {
  const seen = [];
  let resets = 0;
  const f = createFader({ label: "Bass level", value: 0.5, step: 0.01, valueText: "−6.0", onChange: (v) => seen.push(v), onReset: () => resets++ });
  assert.equal(f.el.getAttribute("role"), "slider");
  assert.equal(f.el.getAttribute("aria-orientation"), "vertical");
  assert.equal(f.el.getAttribute("aria-label"), "Bass level");
  assert.equal(f.el.getAttribute("aria-valuetext"), "−6.0");
  assert.equal(f.el.style.getPropertyValue("--fader-pos"), "0.5");
  assert.ok(f.el.querySelector(".nc-fader-cap"), "a flat cap, not the round thumb");
  key(f.el, "ArrowUp");
  key(f.el, "PageDown");
  key(f.el, "ArrowUp", true);
  assert.deepEqual(seen.map((v) => Math.round(v * 10000) / 10000), [0.51, 0.41, 0.4125]);
  key(f.el, "End");
  key(f.el, "End");
  assert.equal(seen.at(-1), 1);
  assert.equal(seen.length, 4, "no change, no onChange");
  f.el.dispatchEvent(new Event("dblclick"));
  assert.equal(resets, 1);
  f.set(0.2);
  assert.equal(f.value, 0.2);
  assert.equal(seen.length, 4, "set() does not call onChange");
  assert.equal(faderHandle(f.el), f);
});

test("createMeter: rises at once, falls back, holds its peak, and the clip light latches until clicked", () => {
  let cleared = 0;
  const m = createMeter({ channels: 2, label: "Master", onClear: () => cleared++ });
  const bars = m.el.querySelectorAll(".nc-meter-bar");
  assert.equal(bars.length, 2, "stereo: two-sided");
  assert.equal(m.el.querySelector(".nc-meter-bars").getAttribute("aria-hidden"), "true");
  const rms = () => bars[0].querySelector(".nc-meter-rms").style.transform;
  const peak = () => bars[0].querySelector(".nc-meter-peak").style.transform;
  m.update([{ peak: 0.8, rms: 0.5 }, { peak: 0.7, rms: 0.4 }], 0.016);
  assert.equal(peak(), "scaleY(0.8)");
  assert.equal(rms(), "scaleY(0.5)");
  m.update([{ peak: 0, rms: 0 }, { peak: 0, rms: 0 }], 0.1);
  const after = Number(peak().match(/[\d.]+/)[0]);
  assert.ok(after > 0 && after < 0.8, `falls back, not at once (${after})`);
  const hold = bars[0].querySelector(".nc-meter-hold");
  assert.equal(hold.style.transform, "translateY(20%)", "the hold line stays at the peak");
  assert.equal(m.clipped, false);
  m.update([{ peak: 1, rms: 0.7, over: true }], 0.016);
  m.update([{ peak: 0.1, rms: 0.1 }], 1);
  const light = m.el.querySelector(".nc-meter-clip");
  assert.equal(light.dataset.lit, "true", "latched");
  assert.equal(light.getAttribute("aria-pressed"), "true");
  click(light);
  assert.equal(light.dataset.lit, "false");
  assert.equal(cleared, 1);
  assert.equal(meterHandle(m.el), m);
  assert.equal(cssSeconds(".2s", 1), 0.2);
  assert.equal(cssSeconds("1500ms", 1), 1.5);
  assert.equal(cssSeconds("", 0.3), 0.3);
});

function consoleDef(state, calls) {
  const ticks = [
    { value: 0.9, label: "0" },
    { value: 0.5, label: "−24" },
  ];
  const strip = (id, label, extra = {}) => ({
    type: "strip",
    id,
    label,
    value: state[id],
    valueText: String(state[id]),
    defaultValue: 0.8,
    ticks,
    onChange: (v) => calls.push([id, v]),
    ...extra,
  });
  return {
    id: "mix",
    title: "Mix",
    layout: "console",
    sections: [
      {
        id: "strips",
        area: "strips",
        controls: [
          strip("bass", "Bass", {
            mute: state.mute,
            silent: state.mute,
            onMute: () => calls.push(["mute"]),
            onSolo: () => calls.push(["solo"]),
            sends: [{ id: "bass-a", label: "A", min: 0, max: 1, value: 0.25, defaultValue: 0, valueText: "−12 dB", onChange: (v) => calls.push(["send", v]) }],
          }),
        ],
      },
      { id: "fx", area: "fx", controls: [{ type: "fx", id: "rev", title: "Reverb", depth: 1, on: true, controls: [] }] },
      { id: "master", area: "master", controls: [strip("master", "Master", { master: true, channels: 2 })] },
    ],
  };
}

test("strip control: name, M/S, compact sends, fader + scale + meter, readout; patches in place", () => {
  const state = { bass: 0.8, master: 0.9, mute: false };
  const calls = [];
  const mod = defineModule(consoleDef(state, calls), "nc-ui.test.console");
  document.body.append(mod.el);
  const body = mod.el.querySelector(".nc-module-body");
  assert.equal(body.dataset.ncLayout, "console");
  assert.deepEqual([...body.children].map((n) => n.dataset.ncArea), ["strips", "fx", "master"]);
  const strip = mod.el.querySelector('.nc-strip[data-nc-id="bass"]');
  assert.equal(strip.querySelector(".nc-strip-name").textContent, "Bass");
  assert.equal(strip.querySelectorAll(".nc-ms").length, 2);
  assert.ok(strip.querySelector('.nc-field[data-nc-compact] .nc-knob'), "sends are compact knobs");
  assert.equal(strip.querySelector(".nc-knob").getAttribute("aria-valuetext"), "−12 dB");
  assert.deepEqual(
    [...strip.querySelector(".nc-strip-body").children].map((n) => n.className),
    ["nc-scale", "nc-fader", "nc-meter"],
  );
  assert.deepEqual([...strip.querySelectorAll(".nc-scale-tick")].map((t) => t.textContent), ["0", "−24"]);
  assert.equal(strip.querySelector(".nc-strip-db").textContent, "0.8");
  const master = mod.el.querySelector('.nc-strip[data-nc-id="master"]');
  assert.ok(master.hasAttribute("data-nc-master"));
  assert.equal(master.querySelectorAll(".nc-meter-bar").length, 2);
  assert.equal(master.querySelectorAll(".nc-ms").length, 0);
  assert.ok(master.querySelector(".nc-strip-ms") && master.querySelector(".nc-strip-sends"), "the master keeps the rows, so faders line up");

  // Interactions reach the live definition.
  click(strip.querySelector(".nc-ms-wrap"));
  key(strip.querySelector(".nc-fader"), "ArrowDown");
  strip.querySelector(".nc-strip-db").dispatchEvent(new Event("dblclick"));
  assert.deepEqual(calls.map((c) => c[0]), ["mute", "bass", "bass"]);
  assert.equal(calls[2][1], 0.8, "double-click on the readout returns to defaultValue");

  // Patch in place: same nodes, new values; the meter handle survives.
  const meter = stripMeter(mod.el, "bass");
  assert.ok(meter);
  state.bass = 0.3;
  state.mute = true;
  mod.update(consoleDef(state, calls));
  assert.equal(mod.el.querySelector('.nc-strip[data-nc-id="bass"]'), strip);
  assert.equal(stripMeter(mod.el, "bass"), meter);
  assert.equal(strip.querySelector(".nc-fader").style.getPropertyValue("--fader-pos"), "0.3");
  assert.equal(strip.querySelector('[data-nc-ms="mute"]').getAttribute("aria-pressed"), "true");
  assert.equal(strip.dataset.silent, "true");
  assert.equal(strip.dataset.ncIdentity, undefined, "no identity colour on strips (Peter)");
  mod.el.remove();
});

test("console CSS: tokens only; strips scroll on phones with the master pinned; FX cards stack under", () => {
  for (const sel of [".nc-strip", ".nc-fader-cap", ".nc-meter-bar", ".nc-meter-rms", ".nc-meter-clip", ".nc-scale", ".nc-strip-body"]) {
    const r = rule(sel);
    assert.doesNotMatch(r, /#[0-9a-f]{3,8}\b|rgb|hsl|\d+px/i, `${sel} uses tokens only`);
  }
  assert.match(rule(".nc-strip"), /width: var\(--nc-ui-strip-width\)/);
  assert.match(rule(".nc-fader-cap"), /background: var\(--nc-ui-fader-cap\)/);
  assert.doesNotMatch(rule(".nc-fader-cap"), /border-radius/, "a flat cap");
  assert.match(rule(".nc-meter-peak, .nc-meter-rms"), /transform-origin: bottom/);
  assert.match(rule(".nc-meter-peak, .nc-meter-rms"), /transition: none/);
  assert.match(rule('.nc-meter-clip[data-lit="true"]'), /background: var\(--nc-ui-meter-clip\)/);
  assert.match(rule(".nc-meter-rms") + rule(".nc-meter-peak"), /meter-fill|meter-peak/);
  assert.match(css, /@media \(max-width: 1023px\) \{\s*\.nc-module-body\[data-nc-layout="console"\] \{[^}]*"strips meters master" "fx fx fx"/);
  assert.match(css, /\[data-nc-area="strips"\] \{[^}]*overflow-x: auto/);
  // Identity colours belong to each instrument's own title only (Peter): never on a strip, except as the soft wash of
  // filled panels, an option the player turns on (Peter, 2026-11-19), and only under :root[data-nc-fill].
  const unfilled = css.replace(/^:root\[data-nc-fill\][^{]*\{[^}]*\}\n/gm, "").replace(/^@media \(prefers-color-scheme: dark\) \{\n  :root\[data-nc-fill\][^{]*\{[^}]*\}\n\}\n/gm, "");
  assert.doesNotMatch(unfilled, /nc-strip[^{]*identity|instrument-(astrid|petra|olive)\)[^;]*;[^}]*\}[^{]*nc-strip/);
  for (const m of css.matchAll(/^[^{}\n]*\{[^}]*--nc-strip-identity[^}]*\}/gm)) assert.match(m[0], /^(@media[^{]*\{\s*)?\s*:root\[data-nc-fill\]/, m[0]);
  // The host may colour a channel's cap (the Studio: each instrument's colour, muted); unset it stays ink.
  assert.match(css, /\.nc-strip \.nc-fader-cap \{ background: var\(--nc-strip-cap, var\(--nc-ui-fader-cap/);
  assert.match(css, /@media \(max-width: 768px\) \{[^@]*\.nc-strip\[data-nc-master\] \{ width: var\(--nc-ui-strip-width\); \}/);
});

test("strip: remove × and the typed readout (click opens, Enter commits, Escape cancels)", () => {
  const typed = [];
  const removed = [];
  const def = {
    id: "mix-2",
    title: "Mix",
    compact: true,
    layout: "console",
    sections: [
      {
        id: "strips",
        area: "strips",
        controls: [
          {
            type: "strip",
            id: "bass-2",
            label: "Bass 2",
            value: 0.8,
            valueText: "−6.0",
            onChange: () => {},
            onRemove: (opener) => removed.push(opener.dataset.ncStripRemove),
            onTypeIn: (text) => typed.push(text),
          },
          {
            type: "stripAdd",
            id: "add",
            label: "Add",
            ariaLabel: "Add instrument",
            options: [
              { value: "olive-bass", label: "Bass" },
              { value: "synth", label: "Synth (soon)", disabled: true },
            ],
            onAdd: (v) => typed.push(`add:${v}`),
          },
        ],
      },
    ],
  };
  const mod = defineModule(def, "nc-ui.test.console2");
  document.body.append(mod.el);
  assert.ok(mod.el.hasAttribute("data-nc-compact"), "compact header");
  assert.match(css, /\.nc-module\[data-nc-compact\]\[data-nc-open="true"\] \.nc-module-hd \{ margin-bottom: var\(--nc-ui-head-margin-compact\); \}/);
  const remove = mod.el.querySelector(".nc-strip-remove");
  assert.equal(remove.getAttribute("aria-label"), "Remove Bass 2");
  click(remove);
  assert.equal(removed.length, 1);

  const readout = mod.el.querySelector(".nc-strip-db");
  const open = () => {
    const e = new Event("click", { bubbles: true });
    Object.defineProperty(e, "detail", { value: 0 });
    readout.dispatchEvent(e);
    return mod.el.querySelector(".nc-strip-db-input");
  };
  let input = open();
  assert.ok(input, "a keyboard click opens the type-in at once");
  assert.equal(input.value, "−6.0");
  assert.equal(readout.hidden, true);
  input.value = "-3.5";
  key(input, "Enter");
  assert.deepEqual(typed, ["-3.5"]);
  assert.equal(mod.el.querySelector(".nc-strip-db-input"), null);
  assert.equal(readout.hidden, false);
  input = open();
  input.value = "-60";
  key(input, "Escape");
  assert.deepEqual(typed, ["-3.5"], "Escape cancels");

  const select = mod.el.querySelector(".nc-strip-add select");
  assert.equal(select.getAttribute("aria-label"), "Add instrument");
  assert.deepEqual([...select.options].map((o) => [o.value, o.disabled]), [["", true], ["olive-bass", false], ["synth", true]]);
  // linkedom's select.value is read-only: pick the option the way the test DOM reads it.
  Object.defineProperty(select, "value", { configurable: true, get: () => "olive-bass" });
  select.dispatchEvent(new Event("change"));
  assert.deepEqual(typed, ["-3.5", "add:olive-bass"]);
  mod.el.remove();
});

test("strip add: options with a group sit under it as a heading, after the ungrouped ones", () => {
  installDom();
  const def = {
    id: "groups",
    title: "Mix",
    sections: [
      {
        id: "strips",
        label: "Channels",
        controls: [
          {
            type: "stripAdd",
            id: "add",
            label: "Add",
            options: [
              { value: "arp", label: "Arp", group: "Modules" },
              { value: "synth", label: "Synth" },
              { value: "looper", label: "Looper", group: "Modules" },
            ],
            onAdd: () => {},
          },
        ],
      },
    ],
  };
  const mod = defineModule(def, "nc-ui.test.groups");
  document.body.append(mod.el);
  const select = mod.el.querySelector(".nc-strip-add select");
  const top = [...select.children].map((c) => (c.tagName === "OPTGROUP" ? `[${c.getAttribute("label")}]` : c.value));
  assert.deepEqual(top, ["", "synth", "[Modules]"]);
  assert.deepEqual([...select.querySelectorAll("optgroup option")].map((o) => o.value), ["arp", "looper"]);
  mod.el.remove();
});

test("console: an optional meters area after the FX, left of the master; its own row on phones", () => {
  const meters = { id: "meters", area: "meters", label: "Meters", controls: [{ type: "label", id: "vu", text: "VU" }] };
  const mod = defineModule({
    id: "mixm",
    title: "Mix",
    layout: "console",
    sections: [
      { id: "strips", area: "strips", controls: [] },
      { id: "fx", area: "fx", controls: [] },
      meters,
      { id: "master", area: "master", controls: [] },
    ],
  });
  const body = mod.el.querySelector(".nc-module-body");
  assert.deepEqual([...body.children].map((n) => n.dataset.ncArea), ["strips", "fx", "meters", "master"]);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) auto auto auto;\s*grid-template-areas: "strips fx meters master";/);
  assert.match(rule('.nc-module-body[data-nc-layout="console"] > [data-nc-area="meters"]'), /grid-area: meters;[^}]*background: var\(--nc-ui-module-bg-stack-1\)/);
  assert.match(css, /@media \(max-width: 768px\) \{[^@]*"strips master" "meters meters" "fx fx"/);
});

test("strip sendsHidden: the sends row goes on every strip given it (rows still line up), and comes back", () => {
  const state = { bass: 0.5, master: 0.8, mute: false };
  const calls = [];
  const hide = (def, on) => {
    for (const s of def.sections) for (const c of s.controls) if (c.type === "strip") c.sendsHidden = on;
    return def;
  };
  const m = defineModule(hide(consoleDef(state, calls), true));
  document.body.append(m.el);
  const strips = [...m.el.querySelectorAll(".nc-strip")];
  assert.equal(strips.length, 2);
  for (const s of strips) assert.ok(s.hasAttribute("data-nc-sends-hidden"), "every strip, the master too");
  assert.ok(m.el.querySelector(".nc-strip-sends .nc-field"), "the knobs stay (view only), unseen");
  assert.match(rule(".nc-strip[data-nc-sends-hidden] > .nc-strip-sends"), /display: none/);
  const rows = rule(".nc-strip[data-nc-sends-hidden]").match(/grid-template-rows:([^;]*)/)[1];
  const full = rule(".nc-strip").match(/grid-template-rows:([^;]*)/)[1];
  const knobRows = (t) => t.split("var(--nc-strip-knob-row)").length - 1;
  assert.equal(knobRows(full), 2, "sends and pan rows");
  assert.equal(knobRows(rows), 1, "one knob row fewer: the sends'");
  // Every row named and every child placed by name: hiding the sends never leaves later rows to auto-placement.
  const areas = (sel) => rule(sel).match(/grid-template-areas:([^;]*)/)[1].match(/"[^"]*"/g);
  assert.deepEqual(areas(".nc-strip"), ['". hd ."', '". hacks ."', '"ms ms ms"', '". sends ."', '". pan ."', '". body ."', '". db ."']);
  assert.deepEqual(areas(".nc-strip[data-nc-sends-hidden]"), ['". hd ."', '". hacks ."', '"ms ms ms"', '". pan ."', '". body ."', '". db ."']);
  for (const [part, area] of [["hd", "hd"], ["hacks", "hacks"], ["ms", "ms"], ["sends", "sends"], ["pan", "pan"], ["body", "body"]])
    assert.match(rule(`.nc-strip > .nc-strip-${part}`), new RegExp(`grid-area: ${area};`));
  assert.doesNotMatch(css, /\.nc-strip(\[[^\]]*\])* > \.nc-strip-[a-z-]+ \{[^}]*grid-row:/, "no strip row placed by a row number");
  m.update(hide(consoleDef(state, calls), false));
  for (const s of m.el.querySelectorAll(".nc-strip")) assert.ok(!s.hasAttribute("data-nc-sends-hidden"));
  m.el.remove();
});

test("strip M and S: side by side inside the strip, no overlapping margins; on touch two target-min boxes across the full width", () => {
  assert.match(rule(".nc-strip"), /grid-template-columns: var\(--nc-ui-control-gap\) minmax\(0, 1fr\) var\(--nc-ui-control-gap\);/);
  assert.doesNotMatch(rule(".nc-strip"), /padding-inline/, "the gutters are columns, so M and S can span them");
  assert.match(rule(".nc-strip-ms"), /display: grid;/);
  assert.match(rule(".nc-strip > .nc-strip-ms > .nc-ms-wrap"), /margin: 0;/);
  const coarse = [...css.matchAll(/@media \(pointer: coarse\) \{([^@]*)\}/g)].map((m) => m[1]).join("\n");
  assert.match(coarse, /\.nc-strip \{ --nc-strip-ms-row: var\(--nc-ui-target-min\); \}/, "the M/S row is target-min tall on touch");
  assert.match(coarse, /\.nc-strip-ms \{ grid-auto-columns: minmax\(0, 1fr\); grid-template-rows: var\(--nc-ui-target-min\); column-gap: 0; justify-self: stretch; \}/);
  assert.doesNotMatch(css, /nc-strip[^{]*nc-ms-wrap[^{]*\{[^}]*margin-(top|inline-start): calc/, "no negative-margin overlap in a strip");
});

test("console fx area: as wide as its shown cards, no empty column held (Peter: 'Weird empty slot next to Master')", () => {
  const fx = rule('.nc-module-body[data-nc-layout="console"] > [data-nc-area="fx"]');
  assert.doesNotMatch(fx, /grid-template-columns/, "no fixed column count on wide screens");
  assert.match(fx, /grid-auto-flow: column;/);
  assert.match(fx, /grid-auto-columns: var\(--nc-ui-fx-card-width\);/);
  // Tablets and phones keep their rows under the strips: thirds, then one column, flowing by row.
  assert.match(css, /\[data-nc-area="fx"\] \{ grid-auto-flow: row; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  // A paged area still keeps three cards' width, so the strips never shift on a part-filled page.
  assert.match(css, /\[data-nc-paged\]:not\(:has\(> \.nc-ui-fx\[data-nc-folded\]:not\(\[data-nc-off-page\]\)\)\) \{\s*min-width: calc\(var\(--nc-ui-fx-card-width\) \* 3\);/);
});

test("console fx cards: never taller than the row from 1024 px; header and EQ graph pinned while the rest scrolls", () => {
  const at = css.indexOf("@media (min-width: 1024px) {\n  .nc-module-body[data-nc-layout=\"console\"] > [data-nc-area=\"fx\"]:not(:has(> .nc-ui-fx[data-nc-max=\"row\"])) {");
  assert.ok(at >= 0, "a desktop-only block, maximized rows left out");
  const block = css.slice(at, css.indexOf("\n}\n", at));
  assert.match(block, /height: 0;\s*min-height: 100%;\s*grid-auto-rows: minmax\(0, 1fr\);/, "the area adds no height of its own");
  assert.match(block, /> \.nc-ui-fx:not\(\[data-nc-folded\]\) \{[^}]*padding-top: 0;[^}]*overflow-y: auto;[^}]*scroll-padding-top: var\(--nc-fx-pin-h/);
  assert.match(block, /> :is\(\.nc-ui-fx-hd, \.nc-ui-fx-name\) \{\s*position: sticky;\s*top: 0;/);
  assert.match(block, /> \.nc-eq \{\s*position: sticky;\s*top: var\(--nc-fx-hd-h, 0\);/);
  assert.match(block, /background-attachment: local, scroll;/);
  assert.doesNotMatch(block, /#[0-9a-f]{3,6}\b/i, "tokens only");
});
