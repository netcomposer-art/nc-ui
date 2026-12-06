import type { PresetRecord, PresetStore } from "./presets.js";

/** What an instrument reads from one of its preset files; null when the file isn't one. */
export interface PresetFromFile {
  data: object;
  fv?: number;
  name?: string;
  category?: string;
  tags?: string[];
  by?: string;
}

export interface PresetFolderOptions {
  /** The instrument's subfolder, e.g. "ASTRID". */
  instrument: string;
  store: PresetStore;
  /** A Mine record as the text of the instrument's own preset file. */
  toFile(rec: PresetRecord): string;
  /** The preset in a file of this instrument's, or null. */
  fromFile(text: string, fileName: string): PresetFromFile | null;
  defaultCategory?: string;
  /** The file types read; the first is the one written. Default [".json"]. */
  extensions?: string[];
  idb?: IDBFactory | null;
  win?: Window | typeof globalThis;
  local?: Storage | null;
}

export type PresetFolderState = "unsupported" | "none" | "ask" | "on";

export interface PresetFolder {
  readonly ready: Promise<void>;
  readonly state: PresetFolderState;
  readonly name: string;
  readonly notNow: boolean;
  setNotNow(v?: boolean): void;
  onChange(l: () => void): () => void;
  link(): Promise<{ found: number; added: number } | null>;
  reconnect(): Promise<boolean>;
  unlink(): Promise<void>;
  sync(): Promise<{ found: number; added: number } | null>;
  importFiles(files: File[]): Promise<number>;
}

export const REMOVED: string;
export function presetFolderSupported(win?: unknown): boolean;
export function fileStem(name: string): string;
export function createPresetFolder(opts: PresetFolderOptions): PresetFolder;
