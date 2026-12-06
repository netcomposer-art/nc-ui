// Presets: your folder on this computer (Peter, 2026-12-06, specs/preset-folder.md).
//
// One folder, linked once, for every instrument on this site (the link lives in this browser's IndexedDB, which the
// instruments and the Studio share). It is the home of Mine: every preset of yours is a file in it, and every preset
// file in it is under Mine.
//   - Each instrument saves into its own subfolder (ASTRID/, PETRA/…), and a subfolder inside that is a category:
//     ASTRID/Pads & Strings/Velvet Night.json. The file's name is the preset's name.
//   - Files are found by what is inside them (the instrument's `fromFile`), wherever they sit, so files saved before
//     (Peter's own folder) keep their place.
//   - Delete moves the file to Removed/; nothing is erased.
//   - Changes made in Finder come in when the tab comes back (focus, visibility) and when the library opens.
// The browser keeps a copy of everything, so presets play while the folder can't be reached (Chrome asks again after
// a restart: one Reconnect click, none with its "Allow on every visit").
// Chrome and Edge only (showDirectoryPicker); Safari and Firefox get `importFiles` (a one-way "Add from a folder").

import { NAME_MAX, mineFrom, presetProblem } from "./presets.js";

const DB = "netcomposer-preset-folder";
const KEY = "root";
const NOT_NOW = "netcomposer.presets.folder.notNow";
export const REMOVED = "Removed";
const MAX_FILE = 1 << 20;
const MAX_DEPTH = 5;

/** Whether this browser can link a folder (Chrome, Edge). */
export function presetFolderSupported(win = globalThis) {
  return typeof win?.showDirectoryPicker === "function";
}

/** A preset name as a file name: no path or reserved characters, no leading dot, at most NAME_MAX. */
export function fileStem(name) {
  const s = String(name ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/^[.\s]+/, "")
    .replace(/\s+$/, "")
    .slice(0, NAME_MAX);
  return s || "Untitled";
}

const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function openDb(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("handles");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function handleStore(idb) {
  let dbp = null;
  const db = () => (idb ? (dbp ??= openDb(idb).catch(() => null)) : Promise.resolve(null));
  const run = async (mode, fn) => {
    const d = await db();
    if (!d) return undefined;
    return new Promise((resolve) => {
      const tx = d.transaction("handles", mode);
      const req = fn(tx.objectStore("handles"));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => resolve(undefined);
    });
  };
  return {
    get: () => run("readonly", (s) => s.get(KEY)),
    set: (h) => run("readwrite", (s) => s.put(h, KEY)),
    clear: () => run("readwrite", (s) => s.delete(KEY)),
  };
}

async function dirAt(root, parts, create) {
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}

async function writeText(root, path, text) {
  const parts = path.split("/");
  const dir = await dirAt(root, parts.slice(0, -1), true);
  const fh = await dir.getFileHandle(parts.at(-1), { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
  return (await fh.getFile()).lastModified;
}

async function exists(root, path) {
  const parts = path.split("/");
  try {
    const dir = await dirAt(root, parts.slice(0, -1), false);
    await dir.getFileHandle(parts.at(-1));
    return true;
  } catch {
    return false;
  }
}

async function removeFile(root, path) {
  const parts = path.split("/");
  try {
    const dir = await dirAt(root, parts.slice(0, -1), false);
    await dir.removeEntry(parts.at(-1));
  } catch {
    /* already gone */
  }
}

async function readFile(root, path) {
  const parts = path.split("/");
  const dir = await dirAt(root, parts.slice(0, -1), false);
  return (await dir.getFileHandle(parts.at(-1))).getFile();
}

/** Every file of one of `exts` under `dir` (not Removed/ or dot folders), as { path, file }. */
async function walk(dir, exts, prefix = "", depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out;
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith(".")) continue;
    const path = prefix ? `${prefix}/${name}` : name;
    if (h.kind === "directory") {
      if (depth === 0 && name === REMOVED) continue;
      await walk(h, exts, path, depth + 1, out);
    } else if (exts.test(name)) {
      const file = await h.getFile();
      if (file.size <= MAX_FILE) out.push({ path, file });
    }
  }
  return out;
}

/**
 * Link one instrument's preset store to the folder.
 *  - `instrument`: its subfolder ("ASTRID").
 *  - `toFile(rec)`: a Mine record as the text of the instrument's own preset file.
 *  - `fromFile(text, fileName)`: { data, fv?, name?, category?, tags?, by? } when the file is one of this instrument's
 *    presets, else null (never throws for a file that isn't).
 *  - `defaultCategory`: for a file outside a category folder that names none.
 *  - `extensions`: the file types read, the first one written (default [".json"]; PETRA: [".rhythm", ".json"]).
 * It wraps the store's put, update and remove, so a Save, a Save as…, an Undo, a rename, a move to another category and
 * a delete reach the folder with no change in the instrument.
 */
export function createPresetFolder({
  instrument,
  store,
  toFile,
  fromFile,
  defaultCategory = "Other",
  extensions = [".json"],
  idb = globalThis.indexedDB ?? null,
  win = globalThis,
  local = globalThis.localStorage ?? null,
} = {}) {
  const handles = handleStore(idb);
  const EXT = extensions[0];
  const exts = new RegExp(`(${extensions.map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, "i");
  const stem = (fileName) => fileName.replace(exts, "");
  const listeners = new Set();
  let root = null;
  /** "unsupported" | "none" | "ask" (linked, Chrome wants a click) | "on" */
  let state = presetFolderSupported(win) ? "none" : "unsupported";
  let syncing = null;
  let quiet = 0;
  const emit = () => {
    for (const l of [...listeners])
      try {
        l();
      } catch {
        /* a listener's problem stays its own */
      }
  };
  const set = (s) => {
    if (state !== s) {
      state = s;
      emit();
    }
  };
  const base = { put: store.put.bind(store), update: store.update.bind(store), remove: store.remove.bind(store) };
  // Writes made by the folder itself (a file's path and time on its record) don't go back out to the folder.
  const silently = async (fn) => {
    quiet++;
    try {
      return await fn();
    } finally {
      quiet--;
    }
  };
  const own = `${instrument}/`;
  const categoryOf = (path) => {
    const parts = path.split("/");
    return parts.length >= 3 && parts[0] === instrument ? parts[1] : null;
  };
  /** Where a record's file belongs: a file outside the instrument's folder stays put until its category changes. */
  const pathFor = (rec, prev) => {
    const moved = prev && prev.category !== rec.category;
    const inPlace = rec.file && !moved && (!rec.file.startsWith(own) || categoryOf(rec.file) === rec.category);
    const dir = inPlace ? rec.file.split("/").slice(0, -1).join("/") : `${instrument}/${fileStem(rec.category)}`;
    const was = rec.file?.split("/").pop();
    if (inPlace && !rec.file.startsWith(own) && stem(was) === fileStem(rec.name)) return rec.file;
    return `${dir ? `${dir}/` : ""}${fileStem(rec.name)}${inPlace && was ? was.slice(stem(was).length) : EXT}`;
  };
  const taken = (path, id) => store.list().some((r) => r.id !== id && r.file === path);
  const freePath = async (path, id) => {
    let p = path;
    const ext = path.slice(stem(path).length);
    for (let n = 2; (taken(p, id) || (await exists(root, p))) && n < 100; n++) p = `${stem(path)} ${n}${ext}`;
    return p;
  };

  // Writes, moves and the folder check never overlap: a check mid-write could miss a file being replaced and take the
  // preset for one deleted in Finder.
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
  const writeRec = (rec, prev) => serial(() => writeNow(rec, prev));

  async function writeNow(rec, prev) {
    if (state !== "on" || rec.source !== "mine") return;
    try {
      let path = pathFor(rec, prev);
      if (path !== rec.file) path = await freePath(path, rec.id);
      const fileMod = await writeText(root, path, toFile(rec));
      if (rec.file && rec.file !== path) await removeFile(root, rec.file);
      const cur = store.get(rec.id);
      if (cur) await silently(() => base.put({ ...cur, file: path, fileMod, fileDirty: undefined }));
    } catch {
      // Permission went (a restart, a revoke) or the folder moved: keep it marked, write it on the next sync.
      const cur = store.get(rec.id);
      if (cur) await silently(() => base.put({ ...cur, fileDirty: true }));
      void check();
    }
  }

  const toRemoved = (path) => serial(() => removeNow(path));
  async function removeNow(path) {
    if (state !== "on" || !path) return;
    try {
      const f = await readFile(root, path);
      const name = path.split("/").pop();
      let to = `${REMOVED}/${name}`;
      for (let n = 2; (await exists(root, to)) && n < 1000; n++) to = `${REMOVED}/${stem(name)} ${n}${name.slice(stem(name).length)}`;
      await writeText(root, to, await f.text());
      await removeFile(root, path);
    } catch {
      /* gone already */
    }
  }

  store.put = async (...recs) => {
    const prev = recs.map((r) => store.get(r.id));
    await base.put(...recs);
    if (!quiet) for (const [i, r] of recs.entries()) await writeRec(store.get(r.id) ?? r, prev[i]);
  };
  store.update = async (id, patch, now) => {
    const prev = store.get(id);
    const next = await base.update(id, patch, now);
    if (!quiet) await writeRec(next, prev);
    return next;
  };
  store.remove = async (id) => {
    const rec = store.get(id);
    const ok = await base.remove(id);
    if (ok && !quiet && rec?.file) await toRemoved(rec.file);
    return ok;
  };

  /** Bring the folder and the store together. Returns { found, added }, or null when the folder can't be read. */
  async function sync() {
    if (state !== "on") return null;
    syncing ??= serial(async () => {
      await store.ready;
      let files;
      try {
        files = await walk(root, exts);
      } catch {
        await check();
        return null;
      }
      const seen = [];
      for (const { path, file } of files) {
        let parsed = null;
        try {
          parsed = fromFile(await file.text(), file.name);
        } catch {
          parsed = null;
        }
        if (parsed?.data) seen.push({ path, mod: file.lastModified, parsed });
      }
      const mine = () => store.list().filter((r) => r.source === "mine");
      const onDisk = new Set(seen.map((s) => s.path));
      let missing = mine().filter((r) => r.file && !onDisk.has(r.file) && !r.fileDirty);
      const byPath = new Map(mine().filter((r) => r.file).map((r) => [r.file, r]));
      let added = 0;
      const rec = (s, r) => {
        const category = categoryOf(s.path) ?? s.parsed.category ?? r?.category ?? defaultCategory;
        const name = stem(s.path.split("/").pop());
        return { category, name };
      };
      for (const s of seen) {
        const r = byPath.get(s.path);
        if (r) {
          if (r.fileDirty) continue;
          if (s.mod > (r.fileMod ?? 0)) {
            const { category, name } = rec(s, r);
            await silently(() => base.put({ ...r, data: structuredClone(s.parsed.data), name, category, fileMod: s.mod, updated: new Date(s.mod).toISOString() }));
          }
          continue;
        }
        // Moved or renamed in Finder: the same preset, a new path (its id, and so its Fav pad, stay).
        const moved = missing.find((m) => sameData(m.data, s.parsed.data));
        const unfiled = moved ? null : mine().find((m) => !m.file && sameData(m.data, s.parsed.data));
        const was = moved ?? unfiled;
        const { category, name } = rec(s, was);
        if (was) {
          missing = missing.filter((m) => m !== moved);
          await silently(() => base.put({ ...was, file: s.path, fileMod: s.mod, name, category }));
          continue;
        }
        let fresh;
        try {
          fresh = mineFrom({ format: store.format, fv: s.parsed.fv, data: s.parsed.data, name, category, tags: s.parsed.tags, by: s.parsed.by });
        } catch {
          continue;
        }
        if (presetProblem(fresh)) continue;
        await silently(() => base.put({ ...fresh, file: s.path, fileMod: s.mod }));
        added++;
      }
      // Deleted in Finder (looked at once more, file by file).
      for (const m of missing) if (!(await exists(root, m.file))) await silently(() => base.remove(m.id));
      // Yours with no file yet (saved before the link, or while it was away): into the folder.
      for (const r of mine().filter((x) => !x.file || x.fileDirty)) await writeNow(r);
      return { found: seen.length, added };
    }).finally(() => {
      syncing = null;
    });
    return syncing;
  }

  async function check() {
    if (state === "unsupported") return state;
    root ??= (await handles.get()) ?? null;
    if (!root) return (set("none"), state);
    let p = "denied";
    try {
      p = await root.queryPermission({ mode: "readwrite" });
    } catch {
      /* gone */
    }
    set(p === "granted" ? "on" : "ask");
    return state;
  }

  const ready = (async () => {
    await check();
    if (state === "on") await sync();
  })();

  let last = 0;
  const again = () => {
    if (state !== "on" || Date.now() - last < 1500) return;
    last = Date.now();
    void sync().then(emit);
  };
  win.addEventListener?.("focus", again);
  win.document?.addEventListener?.("visibilitychange", () => win.document.visibilityState === "visible" && again());

  const folder = {
    ready,
    get state() {
      return state;
    },
    /** The linked folder's name. */
    get name() {
      return root?.name ?? "";
    },
    /** Whether the first-visit card was put away with Not now. */
    get notNow() {
      try {
        return local?.getItem(NOT_NOW) === "1";
      } catch {
        return false;
      }
    },
    setNotNow(v = true) {
      try {
        if (v) local?.setItem(NOT_NOW, "1");
        else local?.removeItem(NOT_NOW);
      } catch {
        /* storage blocked */
      }
      emit();
    },
    onChange(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Choose a folder (from a click). Resolves { found, added } or null when cancelled. */
    async link() {
      let h;
      try {
        h = await win.showDirectoryPicker({ id: "triki-presets", mode: "readwrite", startIn: "documents" });
      } catch {
        return null;
      }
      root = h;
      await handles.set(h);
      // A new folder: what was filed in another one is filed again here (matched by content first, so nothing doubles).
      await store.ready;
      for (const r of store.list().filter((x) => x.source === "mine" && x.file))
        await silently(() => base.put({ ...r, file: undefined, fileMod: undefined, fileDirty: undefined }));
      set("on");
      folder.setNotNow(false);
      const r = await sync();
      emit();
      return r;
    },
    /** After a restart Chrome asks again (from a click). */
    async reconnect() {
      if (!root) return false;
      try {
        if ((await root.requestPermission({ mode: "readwrite" })) !== "granted") return false;
      } catch {
        return false;
      }
      set("on");
      await sync();
      emit();
      return true;
    },
    /** Forget the folder; your presets stay, in this browser. */
    async unlink() {
      await handles.clear();
      root = null;
      set("none");
    },
    sync: async () => {
      const r = await sync();
      emit();
      return r;
    },
    /** Safari, Firefox: add the presets in a chosen folder (an <input webkitdirectory>'s files), once. */
    async importFiles(files) {
      await store.ready;
      let added = 0;
      for (const f of files) {
        if (!exts.test(f.name) || f.size > MAX_FILE) continue;
        let parsed = null;
        try {
          parsed = fromFile(await f.text(), f.name);
        } catch {
          parsed = null;
        }
        if (!parsed?.data) continue;
        if (store.list().some((r) => r.source === "mine" && sameData(r.data, parsed.data))) continue;
        const parts = String(f.webkitRelativePath || f.name).split("/");
        const inst = parts.indexOf(instrument);
        const category = (inst >= 0 && parts.length - inst >= 3 ? parts[inst + 1] : null) ?? parsed.category ?? defaultCategory;
        try {
          await base.put(mineFrom({ format: store.format, fv: parsed.fv, data: parsed.data, name: stem(f.name), category, tags: parsed.tags, by: parsed.by }));
          added++;
        } catch {
          /* skip a bad one */
        }
      }
      return added;
    },
  };
  return folder;
}
