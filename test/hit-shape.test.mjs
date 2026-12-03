import assert from "node:assert/strict";
import { test } from "node:test";
import { installDom } from "./helpers/dom.mjs";

installDom();
const { createHitShape, HIT_SHAPE_DECAYS } = await import("../src/primitives/hit-shape.js");

const base = { shape: "hit", decay: 0.5, velocity: 1, step: "random", steps: 8 };

test("hit-shape: Hit shows Decay and Velocity; Step shows Each hit and Steps; every change reaches the host", () => {
  const got = [];
  const h = createHitShape({ id: "mod-1-hit", shape: base, voice: "Kick", onChange: (s) => got.push(s) });
  document.body.append(h.el);
  const pressed = () => [...h.el.querySelectorAll("button[aria-pressed=true]")].map((b) => b.dataset.ncHitChoice);
  assert.deepEqual(pressed(), ["hit", "random"]);
  assert.equal(h.el.querySelector('[data-nc-hit-pair="hit"]').hidden, false);
  assert.equal(h.el.querySelector('[data-nc-hit-line="Each hit"]').hidden, true);
  const decay = h.el.querySelector("#mod-1-hit-decay");
  assert.equal(decay.closest(".nc-field").querySelector("[data-nc-readout]").textContent, "1/8");
  decay.value = "6";
  decay.dispatchEvent(new Event("input"));
  assert.equal(got.at(-1).decay, 4);
  h.el.querySelector('button[data-nc-hit-choice="step"]').click();
  assert.equal(got.at(-1).shape, "step");
  assert.equal(h.el.querySelector('[data-nc-hit-pair="hit"]').hidden, true);
  h.el.querySelector('button[data-nc-hit-choice="up"]').click();
  assert.equal(got.at(-1).step, "up");
  assert.equal(HIT_SHAPE_DECAYS.length, 7);
});

test("hit-shape: the plot draws the bar's hits and the row's line, once per key", () => {
  const h = createHitShape({ id: "p", shape: base, voice: "Kick", onChange: () => {} });
  let calls = 0;
  h.plot([{ beat: 4, velocity: 1 }, { beat: 5, velocity: 0.5 }], 4, () => (calls++, 0.5), 1);
  assert.equal(h.el.querySelectorAll("[data-nc-hit-ticks] rect").length, 2);
  assert.match(h.el.querySelector("[data-nc-hit-caption]").textContent, /2 hits of the kick/);
  const before = calls;
  h.plot([], 4, () => 0, 1);
  assert.equal(calls, before);
  h.plot([], 4, () => 0, 2, [{ beat: 4, value: 1 }, { beat: 4.25, value: 0.5 }]);
  assert.equal(h.el.querySelectorAll("[data-nc-hit-marks] circle").length, 2);
});
