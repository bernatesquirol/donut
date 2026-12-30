import type { AppConfig } from "../config";
import { fileKey, IN_FILE } from "../file/file";
import {
  firebaseConfigured,
  type FirebaseConfig,
} from "../persistence/firebase";
import { isOffline } from "./offlineFlag";

/**
 * A tiny path-addressed database: the five operations the show needs.
 *
 * Firebase Realtime Database when it is configured; otherwise one JSON tree in
 * localStorage, with `storage` events carrying changes to the other tabs — so
 * the admin, the big screen and a couple of "phones" can be rehearsed in tabs
 * of one browser with no project at all.
 */
export interface Db {
  readonly kind: "firebase" | "local";
  get<T>(path: string): Promise<T | null>;
  set(path: string, value: unknown): Promise<void>;
  /** Multi-path write: keys are paths relative to `path`. */
  update(path: string, values: Record<string, unknown>): Promise<void>;
  remove(path: string): Promise<void>;
  /** Fires with the current value, then on every change. Returns the unsubscribe. */
  on<T>(path: string, cb: (value: T | null) => void): () => void;
  /** Milliseconds to add to Date.now() for server time. */
  serverOffset(): Promise<number>;
  /** Fires with true/false as the link to the server comes and goes. */
  onConnected(cb: (connected: boolean) => void): () => void;
  /**
   * Drop the socket and open a new one now, instead of waiting for the SDK's
   * back-off (which can stretch to tens of seconds after a phone has slept).
   */
  reconnect(): void;
}

/** Where everything lives. */
export const paths = {
  show: (id: string) => `donut-shows/${id}`,
  shows: () => `donut-shows`,
  /** Which show is open: everybody who connects follows this. */
  current: () => `donut-live/current`,
  controls: () => `donut-live/control`,
  control: (id: string) => `donut-live/control/${id}`,
  stage: (id: string) => `donut-live/stage/${id}`,
  /** The last sounds fired, for every admin page to play: see cues.ts. */
  cues: (id: string) => `donut-live/cues/${id}`,
  /** The contestants' photos, apart from the show: they are heavy. */
  photos: (id: string) => `donut-live/photos/${id}`,
  /** What they were cut from, for the admin only. */
  originals: (id: string) => `donut-live/photoOriginals/${id}`,
  /** Codes already used, so that no two runs share one. */
  code: (code: string) => `donut-live/codes/${code}`,
  // The public's, by the code of the run: see Control.
  players: (code: string) => `donut-live/players/${code}`,
  player: (code: string, pid: string) => `donut-live/players/${code}/${pid}`,
  answers: (code: string, ask: string) => `donut-live/answers/${code}/${ask}`,
  answer: (code: string, ask: string, pid: string) =>
    `donut-live/answers/${code}/${ask}/${pid}`,
};

export interface Current {
  showId: string;
  openedAt: number;
}

/** One of each at most: the start page reads the real one and plays the trial. */
const shared: { trial?: Db; real?: Db; offline?: Db } = {};

export function createDb(config: AppConfig): Db {
  if (config.live.trial) return (shared.trial ??= new LocalDb("donut.trial"));
  if (firebaseConfigured(config.live.firebase) && isOffline()) return localDb();
  return onlineDb(config);
}

/** This browser's copy, for the offline mode: see offline.ts. */
export function localDb(): Db {
  return (shared.offline ??= new LocalDb("donut.offline.db"));
}

/** The real one, offline mode or not. */
export function onlineDb(config: AppConfig): Db {
  const fb = config.live.firebase;
  return (shared.real ??= firebaseConfigured(fb)
    ? new FirebaseDb(fb)
    : new LocalDb(IN_FILE ? fileKey : "donut.db"));
}

/** Firebase rejects `undefined`; a JSON round trip drops it. */
function clean(value: unknown): unknown {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

// --- Firebase ---------------------------------------------------------------

type Sdk = typeof import("firebase/database");

class FirebaseDb implements Db {
  readonly kind = "firebase" as const;
  private wired: Promise<{
    db: import("firebase/database").Database;
    sdk: Sdk;
  }> | null = null;
  private offset: Promise<number> | null = null;

  constructor(private config: FirebaseConfig) {}

  private connect() {
    if (!this.wired) {
      this.wired = (async () => {
        const [app, sdk] = await Promise.all([
          import("firebase/app"),
          import("firebase/database"),
        ]);
        const existing = app.getApps();
        const instance = existing.length
          ? existing[0]
          : app.initializeApp({ ...this.config });
        return { db: sdk.getDatabase(instance), sdk };
      })();
    }
    return this.wired;
  }

  async get<T>(path: string): Promise<T | null> {
    const { db, sdk } = await this.connect();
    const snap = await sdk.get(sdk.ref(db, path));
    return (snap.val() as T | null) ?? null;
  }

  async set(path: string, value: unknown): Promise<void> {
    const { db, sdk } = await this.connect();
    await sdk.set(sdk.ref(db, path), clean(value));
  }

  async update(path: string, values: Record<string, unknown>): Promise<void> {
    const { db, sdk } = await this.connect();
    await sdk.update(
      // The SDK throws on an empty path: the root is a ref with none.
      path ? sdk.ref(db, path) : sdk.ref(db),
      clean(values) as Record<string, unknown>,
    );
  }

  async remove(path: string): Promise<void> {
    const { db, sdk } = await this.connect();
    await sdk.remove(sdk.ref(db, path));
  }

  on<T>(path: string, cb: (value: T | null) => void): () => void {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void this.connect().then(({ db, sdk }) => {
      if (cancelled) return;
      stop = sdk.onValue(
        sdk.ref(db, path),
        (snap) => cb((snap.val() as T | null) ?? null),
        (err) => console.warn("[db] listen failed", path, err),
      );
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }

  onConnected(cb: (connected: boolean) => void): () => void {
    return this.on<boolean>(".info/connected", (v) => cb(v === true));
  }

  reconnect(): void {
    void this.connect().then(({ db, sdk }) => {
      sdk.goOffline(db);
      sdk.goOnline(db);
    });
  }

  serverOffset(): Promise<number> {
    if (!this.offset) {
      this.offset = this.connect()
        .then(
          ({ db, sdk }) =>
            new Promise<number>((resolve) => {
              const timer = setTimeout(() => resolve(0), 2000);
              // Once connected the SDK already knows, and calls back before
              // `onValue` has returned: `onlyOnce` stops it either way.
              sdk.onValue(
                sdk.ref(db, ".info/serverTimeOffset"),
                (snap) => {
                  clearTimeout(timer);
                  resolve(Number(snap.val()) || 0);
                },
                { onlyOnce: true },
              );
            }),
        )
        .catch(() => 0);
    }
    return this.offset;
  }
}

// --- one browser ------------------------------------------------------------

class LocalDb implements Db {
  readonly kind = "local" as const;
  private listeners = new Set<{
    path: string;
    cb: (v: unknown) => void;
    last: string;
  }>();

  /** `key` is where in localStorage it lives. */
  constructor(private key: string) {
    window.addEventListener("storage", (e) => {
      if (e.key === null || e.key === this.key) this.notify();
    });
  }

  private read(): Record<string, unknown> {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }

  private write(tree: Record<string, unknown>): void {
    localStorage.setItem(this.key, JSON.stringify(tree));
    // `storage` only fires in the other tabs.
    this.notify();
  }

  private notify(): void {
    const tree = this.read();
    for (const l of this.listeners) {
      const value = at(tree, l.path);
      const json = JSON.stringify(value ?? null);
      if (json === l.last) continue;
      l.last = json;
      l.cb(value === undefined ? null : JSON.parse(json));
    }
  }

  get<T>(path: string): Promise<T | null> {
    const v = at(this.read(), path);
    return Promise.resolve(v === undefined ? null : (structuredClone(v) as T));
  }

  set(path: string, value: unknown): Promise<void> {
    const tree = this.read();
    put(tree, path, clean(value));
    this.write(tree);
    return Promise.resolve();
  }

  update(path: string, values: Record<string, unknown>): Promise<void> {
    const tree = this.read();
    for (const [rel, value] of Object.entries(values)) {
      put(tree, `${path}/${rel}`, clean(value));
    }
    this.write(tree);
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    return this.set(path, null);
  }

  on<T>(path: string, cb: (value: T | null) => void): () => void {
    const value = at(this.read(), path);
    const entry = {
      path,
      cb: cb as (v: unknown) => void,
      last: JSON.stringify(value ?? null),
    };
    this.listeners.add(entry);
    queueMicrotask(() =>
      cb(value === undefined ? null : (structuredClone(value) as T)),
    );
    return () => {
      this.listeners.delete(entry);
    };
  }

  serverOffset(): Promise<number> {
    return Promise.resolve(0);
  }

  onConnected(cb: (connected: boolean) => void): () => void {
    queueMicrotask(() => cb(true));
    return () => {};
  }

  reconnect(): void {}
}

function parts(path: string): string[] {
  return path.split("/").filter(Boolean);
}

function at(tree: unknown, path: string): unknown {
  let node = tree;
  for (const p of parts(path)) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[p];
  }
  return node;
}

function put(
  tree: Record<string, unknown>,
  path: string,
  value: unknown,
): void {
  const keys = parts(path);
  let node = tree;
  for (const k of keys.slice(0, -1)) {
    const next = node[k];
    if (next === null || typeof next !== "object") node[k] = {};
    node = node[k] as Record<string, unknown>;
  }
  const last = keys[keys.length - 1];
  if (value === null) delete node[last];
  else node[last] = value;
}
