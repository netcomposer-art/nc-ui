// Your folder (preset-folder.js): linked once, the home of Mine. An in-memory stand-in for Chrome's folder handles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { installDom } from "./helpers/dom.mjs";

const { document } = installDom();
const { createPresetStore, exportFile, importFile, mineFrom } = await import("../src/primitives/presets.js");
const { createPresetFolder, fileStem } = await import("../src/primitives/preset-folder.js");
const { createPresetLibrary } = await import("../src/primitives/preset-library.js");

let clock = 1000;
function fakeDir(name, perm = { v: "granted" }) {
  const kids = new Map();
  const guard = () => {
    if (perm.v !== "granted") throw Object.assign(new Error("not allowed"), { name: "NotAllowedError" });
  };
  const file = (fname, text) => {
    const f = { kind: "file", name: fname, text, mod: ++clock };
    f.getFile = async () => (guard(), { name: fname, size: f.text.length, lastModified: f.mod, text: async () => f.text });
    f.createWritable = async () => {
      guard();
      let buf = "";
      return { write: async (t) => void (buf += t), close: async () => void ((f.text = buf), (f.mod = ++clock)) };
    };
    return f;
  };
  const d = {
    kind: "directory",
    name,
    kids,
    perm,
    async *entries() {
      guard();
      for (const e of [...kids.entries()]) yield e;
    },
    async getDirectoryHandle(n, { create } = {}) {
      guard();
      const k = kids.get(n);
      if (k?.kind === "directory") return k;
      if (!create) throw Object.assign(new Error("none"), { name: "NotFoundError" });
      const nd = fakeDir(n, perm);
      kids.set(n, nd);
      return nd;
    },
    async getFileHandle(n, { create } = {}) {
      guard();
      const k = kids.get(n);
      if (k?.kind === "file") return k;
      if (!create) throw Object.assign(new Error("none"), { name: "NotFoundError" });
      const f = file(n, "");
      kids.set(n, f);
      return f;
    },
    async removeEntry(n) {
      guard();
      kids.delete(n);
    },
    queryPermission: async () => perm.v,
    requestPermission: async () => ((perm.v = perm.grant ?? "granted"), perm.v),
    // test helpers
    put(path, text) {
      const parts = path.split("/");
      let dir = d;
      for (const p of parts.slice(0, -1)) {
        if (!dir.kids.has(p)) dir.kids.set(p, fakeDir(p, perm));
        dir = dir.kids.get(p);
      }
      const f = file(parts.at(-1), text);
      dir.kids.set(parts.at(-1), f);
      return f;
    },
    at(path) {
      let x = d;
      for (const p of path.split("/")) x = x?.kids?.get(p);
      return x?.kind === "file" ? x.text : undefined;
    },
    paths(prefix = "") {
      return [...kids.entries()].flatMap(([n, k]) => (k.kind === "file" ? [`${prefix}${n}`] : k.paths(`${prefix}${n}/`)));
    },
  };
  return d;
}

// An instrument's own file: { format: "astrid", name, settings, preset: { category, tags, by } }.
const toFile = (rec) => JSON.stringify({ format: "astrid", name: rec.name, settings: rec.data, preset: { category: rec.category, tags: rec.tags } });
const fromFile = (text) => {
  const raw = JSON.parse(text);
  if (raw?.format !== "astrid" || typeof raw.settings !== "object") return null;
  return { data: raw.settings, name: raw.name, category: raw.preset?.category, tags: raw.preset?.tags };
};
const old = (cut) => JSON.stringify({ format: "astrid", version: 1, name: "x", settings: { cutoff: cut } });

async function setup({ supported = true, root = fakeDir("TRIKI Presets") } = {}) {
  const store = createPresetStore({ format: "netcomposer.synth", idb: null });
  await store.ready;
  const listeners = {};
  const win = {
    ...(supported ? { showDirectoryPicker: async () => root } : {}),
    addEventListener: (k, f) => (listeners[k] = f),
    document: { addEventListener() {}, visibilityState: "visible" },
  };
  const mem = new Map();
  const local = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const folder = createPresetFolder({ instrument: "ASTRID", store, toFile, fromFile, defaultCategory: "Pads & Strings", idb: null, win, local });
  await folder.ready;
  return { store, folder, root, win };
}
const mine = (store) => store.list().filter((r) => r.source === "mine");
const byName = (store, n) => mine(store).find((r) => r.name === n);

test("file names: no path or reserved characters", () => {
  assert.equal(fileStem("Velvet / Night: 2"), "Velvet - Night- 2");
  assert.equal(fileStem("  .hidden"), "hidden");
  assert.equal(fileStem(""), "Untitled");
});

test("link: the folder's presets come in under Mine, wherever they sit; other files and Removed stay out", async () => {
  const root = fakeDir("TRIKI Presets");
  root.put("6-topsides-scaler.json", old(800));
  root.put("ASTRID/Leads/Lantern Mine.json", old(2400));
  root.put("PETRA/Grooves/Late Bap.json", JSON.stringify({ format: "petra" }));
  root.put("Removed/Gone.json", old(1));
  root.put("notes.txt", "hi");
  const { store, folder } = await setup({ root });
  assert.equal(folder.state, "none");
  const r = await folder.link();
  assert.equal(folder.state, "on");
  assert.equal(folder.name, "TRIKI Presets");
  assert.deepEqual(r, { found: 2, added: 2 });
  const loose = byName(store, "6-topsides-scaler");
  assert.equal(loose.category, "Pads & Strings", "no category folder: the file's own, else the default");
  assert.equal(loose.file, "6-topsides-scaler.json");
  assert.equal(byName(store, "Lantern Mine").category, "Leads", "a subfolder is the category");
});

test("Save as…, Save, rename, category change and delete reach the folder", async () => {
  const { store, folder, root } = await setup();
  await folder.link();
  const rec = mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "Velvet Night", category: "Pads & Strings" });
  await store.put(rec);
  assert.equal(store.get(rec.id).file, "ASTRID/Pads & Strings/Velvet Night.json");
  assert.deepEqual(JSON.parse(root.at("ASTRID/Pads & Strings/Velvet Night.json")).settings, { cutoff: 1 });
  await store.update(rec.id, { data: { cutoff: 2 } });
  assert.deepEqual(JSON.parse(root.at("ASTRID/Pads & Strings/Velvet Night.json")).settings, { cutoff: 2 }, "Save writes over the file");
  await store.update(rec.id, { name: "Velvet Dusk" });
  assert.equal(root.at("ASTRID/Pads & Strings/Velvet Night.json"), undefined);
  assert.ok(root.at("ASTRID/Pads & Strings/Velvet Dusk.json"), "rename renames the file");
  await store.update(rec.id, { category: "Leads" });
  assert.ok(root.at("ASTRID/Leads/Velvet Dusk.json"), "a new category moves the file");
  assert.equal(root.at("ASTRID/Pads & Strings/Velvet Dusk.json"), undefined);
  // Same name twice: the second gets " 2", nothing is written over.
  const twin = mineFrom({ format: "netcomposer.synth", data: { cutoff: 9 }, name: "Velvet Dusk", category: "Leads" });
  await store.put(twin);
  assert.equal(store.get(twin.id).file, "ASTRID/Leads/Velvet Dusk 2.json");
  await store.remove(rec.id);
  assert.equal(root.at("ASTRID/Leads/Velvet Dusk.json"), undefined);
  assert.ok(root.at("Removed/Velvet Dusk.json"), "delete moves the file to Removed");
});

test("an older file outside the instrument's folder is saved in place; a new category moves it in", async () => {
  const root = fakeDir("Mine");
  root.put("6-topsides-scaler.json", old(800));
  const { store, folder } = await setup({ root });
  await folder.link();
  const r = byName(store, "6-topsides-scaler");
  await store.update(r.id, { data: { cutoff: 900 } });
  assert.deepEqual(JSON.parse(root.at("6-topsides-scaler.json")).settings, { cutoff: 900 });
  await store.update(r.id, { category: "Leads" });
  assert.equal(root.at("6-topsides-scaler.json"), undefined);
  assert.ok(root.at("ASTRID/Leads/6-topsides-scaler.json"));
});

test("changes made in Finder come in: an edit, a move (same preset, same id), a delete, a new file", async () => {
  const { store, folder, root } = await setup();
  await folder.link();
  const a = mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "A", category: "Pads & Strings" });
  const b = mineFrom({ format: "netcomposer.synth", data: { cutoff: 2 }, name: "B", category: "Pads & Strings" });
  await store.put(a, b);
  root.put("ASTRID/Pads & Strings/A.json", JSON.stringify({ format: "astrid", settings: { cutoff: 11 } }));
  const bText = root.at("ASTRID/Pads & Strings/B.json");
  await root.kids.get("ASTRID").kids.get("Pads & Strings").removeEntry("B.json");
  root.put("ASTRID/Leads/B renamed.json", bText);
  root.put("ASTRID/Leads/New one.json", old(5));
  await folder.sync();
  assert.deepEqual(store.get(a.id).data, { cutoff: 11 }, "edited in Finder");
  const nb = store.get(b.id);
  assert.ok(nb, "moved in Finder keeps its id (and so its Fav pad)");
  assert.equal(nb.category, "Leads");
  assert.equal(nb.name, "B renamed");
  assert.ok(byName(store, "New one"));
  await root.kids.get("ASTRID").kids.get("Leads").removeEntry("New one.json");
  await folder.sync();
  assert.equal(byName(store, "New one"), undefined, "deleted in Finder");
});

test("yours saved before the link go into the folder; one already there isn't doubled", async () => {
  const root = fakeDir("TRIKI Presets");
  root.put("ASTRID/Leads/Same.json", old(7));
  const { store, folder } = await setup({ root });
  await store.put(mineFrom({ format: "netcomposer.synth", data: { cutoff: 3 }, name: "Before", category: "Pads & Strings" }));
  await store.put(mineFrom({ format: "netcomposer.synth", data: { cutoff: 7 }, name: "Same", category: "Leads" }));
  await folder.link();
  assert.ok(root.at("ASTRID/Pads & Strings/Before.json"));
  assert.equal(mine(store).length, 2);
  assert.equal(byName(store, "Same").file, "ASTRID/Leads/Same.json");
});

test("permission gone (a Chrome restart): Ask, the browser copy keeps the change, Reconnect writes it", async () => {
  const { store, folder, root } = await setup();
  await folder.link();
  const rec = mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "Held", category: "Pads & Strings" });
  await store.put(rec);
  root.perm.v = "prompt";
  await store.update(rec.id, { data: { cutoff: 5 } });
  assert.deepEqual(store.get(rec.id).data, { cutoff: 5 });
  assert.equal(store.get(rec.id).fileDirty, true);
  assert.equal(folder.state, "ask");
  assert.equal(await folder.reconnect(), true);
  assert.equal(folder.state, "on");
  assert.deepEqual(JSON.parse(root.at("ASTRID/Pads & Strings/Held.json")).settings, { cutoff: 5 });
  assert.equal(store.get(rec.id).fileDirty, undefined);
});

test("Export leaves out where a preset sits in this computer's folder; Import drops it too", async () => {
  const { store, folder } = await setup();
  await folder.link();
  await store.put(mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "X", category: "Pads & Strings" }));
  const text = exportFile(store.list());
  assert.ok(!/"file"|fileMod/.test(text));
  const bad = JSON.parse(text);
  bad.presets[0].file = "ASTRID/elsewhere.json";
  assert.equal(importFile(JSON.stringify(bad)).presets[0].file, undefined);
});

test("Safari, Firefox: no link; Add from a folder adds once, categories from subfolders, no doubles", async () => {
  const { store, folder } = await setup({ supported: false });
  assert.equal(folder.state, "unsupported");
  const f = (path, text) => ({ name: path.split("/").pop(), size: text.length, webkitRelativePath: path, text: async () => text });
  const files = [f("TRIKI Presets/ASTRID/Leads/L.json", old(1)), f("TRIKI Presets/old.json", old(2)), f("TRIKI Presets/x.txt", "no")];
  assert.equal(await folder.importFiles(files), 2);
  assert.equal(byName(store, "L").category, "Leads");
  assert.equal(await folder.importFiles(files), 0);
});

test("the library: invitation, Not now, the folder's name, Change and Unlink, the mark on its rows", async () => {
  const { store, folder } = await setup();
  const mk = () =>
    createPresetLibrary({ store, categories: ["Leads", "Pads & Strings"], category: "Pads & Strings", document, onLoad() {}, capture: () => ({ format: "netcomposer.synth", data: {} }), folder });
  let lib = mk();
  const q = (id) => lib.el.querySelector(`[data-nc-id="${id}"]`);
  assert.ok(q("preset-folder-invite"));
  q("preset-folder-not-now").dispatchEvent(new document.defaultView.Event("click"));
  assert.equal(q("preset-folder-invite"), null);
  folder.setNotNow(false);
  lib = mk();
  q("preset-folder-choose").dispatchEvent(new document.defaultView.Event("click"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(q("preset-folder-invite"), null);
  assert.match(q("preset-folder-name").textContent, /TRIKI Presets/);
  assert.match(lib.el.querySelector(".nc-pl-msg").textContent, /Linked to TRIKI Presets/);
  await store.put(mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "Marked", category: "Pads & Strings" }));
  lib.paint();
  assert.ok(lib.el.querySelector('[aria-label="In your folder"]'));
  q("preset-folder-unlink").dispatchEvent(new document.defaultView.Event("click"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(folder.state, "none");
  assert.ok(store.list().some((r) => r.name === "Marked"), "presets stay, in this browser");
});

test("extensions: PETRA writes .rhythm and reads .rhythm and .json; an older .rhythm saved in place keeps its type", async () => {
  const root = fakeDir("TRIKI Presets");
  root.put("old groove.rhythm", old(1));
  root.put("ASTRID/x.txt", "no");
  const store = createPresetStore({ format: "netcomposer.rhythm", idb: null });
  const win = { showDirectoryPicker: async () => root, addEventListener() {}, document: { addEventListener() {} } };
  const folder = createPresetFolder({ instrument: "PETRA", store, toFile, fromFile, defaultCategory: "Grooves", extensions: [".rhythm", ".json"], idb: null, win, local: null });
  await folder.ready;
  assert.deepEqual(await folder.link(), { found: 1, added: 1 });
  const g = byName(store, "old groove");
  assert.ok(g, "named by its file, without .rhythm");
  await store.update(g.id, { data: { cutoff: 2 } });
  assert.deepEqual(JSON.parse(root.at("old groove.rhythm")).settings, { cutoff: 2 }, "saved in place, still .rhythm");
  await store.put(mineFrom({ format: "netcomposer.rhythm", data: { cutoff: 3 }, name: "Late Bap", category: "Grooves" }));
  assert.ok(root.at("PETRA/Grooves/Late Bap.rhythm"));
  await store.put(mineFrom({ format: "netcomposer.rhythm", data: { cutoff: 4 }, name: "Late Bap", category: "Grooves" }));
  assert.ok(root.at("PETRA/Grooves/Late Bap 2.rhythm"));
});

test("a folder check during a save never takes the preset for one deleted in Finder", async () => {
  const { store, folder, root } = await setup();
  await folder.link();
  const rec = mineFrom({ format: "netcomposer.synth", data: { cutoff: 1 }, name: "Busy", category: "Pads & Strings" });
  await store.put(rec);
  // A slow save that takes the file away while it writes (as a swap file replacing it might).
  const dir = root.kids.get("ASTRID").kids.get("Pads & Strings");
  const fh = dir.kids.get("Busy.json");
  const orig = fh.createWritable;
  fh.createWritable = async () => {
    const w = await orig();
    return {
      write: w.write,
      close: async () => {
        dir.kids.delete("Busy.json");
        await new Promise((r) => setTimeout(r, 20));
        dir.kids.set("Busy.json", fh);
        await w.close();
      },
    };
  };
  await Promise.all([store.update(rec.id, { data: { cutoff: 2 } }), new Promise((r) => setTimeout(r, 5)).then(() => folder.sync())]);
  assert.ok(store.get(rec.id), "still there, same id");
  assert.deepEqual(store.get(rec.id).data, { cutoff: 2 });
  assert.equal(mine(store).length, 1);
});
