/**
 * The song clips that are files, kept in the admin's browser.
 *
 * Only admin pages play sound, and a file only on the machine it was loaded on:
 * another admin's hears the built-in sound instead. They go into IndexedDB during
 * preparation, keyed by show and song, and survive reloads. Changing machine
 * on the day means loading them again in the preparation screen.
 */

const DB_NAME = "donut-audio";
const STORE = "clips";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const clipKey = (showId: string, songId: string) => `${showId}/${songId}`;

export interface StoredClip {
  name: string;
  blob: Blob;
}

/** Fired on `window` when a clip is loaded or taken away in this page. */
export const CLIPS_EVENT = "donut-clips";
const announce = () => window.dispatchEvent(new Event(CLIPS_EVENT));

export async function saveClip(
  showId: string,
  songId: string,
  file: File,
): Promise<void> {
  const value: StoredClip = { name: file.name, blob: file };
  await tx("readwrite", (s) => s.put(value, clipKey(showId, songId)));
  announce();
}

export function loadClip(
  showId: string,
  songId: string,
): Promise<StoredClip | undefined> {
  return tx(
    "readonly",
    (s) => s.get(clipKey(showId, songId)) as IDBRequest<StoredClip | undefined>,
  );
}

export async function deleteClip(
  showId: string,
  songId: string,
): Promise<void> {
  await tx(
    "readwrite",
    (s) => s.delete(clipKey(showId, songId)) as IDBRequest<undefined>,
  );
  announce();
}

const clipsOf = (showId: string) =>
  IDBKeyRange.bound(`${showId}/`, `${showId}/\uffff`);

/** Give a copy of a show the same clips, instead of any it had. */
export async function copyClips(from: string, to: string): Promise<void> {
  const keys = await tx("readonly", (s) => s.getAllKeys(clipsOf(from)));
  const clips = await tx("readonly", (s) => s.getAll(clipsOf(from)));
  await deleteClips(to);
  for (const [i, key] of keys.entries()) {
    const songId = String(key).slice(from.length + 1);
    await tx("readwrite", (s) => s.put(clips[i], clipKey(to, songId)));
  }
}

/** Every clip of a show. */
export function deleteClips(showId: string): Promise<undefined> {
  return tx("readwrite", (s) => s.delete(clipsOf(showId)));
}

/** Which songs of a show have a clip loaded on this machine, by song id. */
export async function hasClips(
  showId: string,
  songIds: string[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of songIds) {
    const clip = await loadClip(showId, id).catch(() => undefined);
    if (clip) out[id] = clip.name;
  }
  return out;
}

/**
 * One clip on the admin's machine: play from the top, stop on its own after
 * the phase's seconds, or carry on if the admin wants more.
 */
export class ClipPlayer {
  private audio = new Audio();
  private url = "";
  private start = 0;
  private timer = 0;
  /** Seconds to allow once sound actually starts; 0 = to the end. */
  private pending = 0;
  onState: (playing: boolean) => void = () => {};

  constructor() {
    this.audio.addEventListener("ended", () => this.stopped());
    this.audio.addEventListener("pause", () => this.stopped());
    this.audio.addEventListener("play", () => this.onState(true));
    // Timed from "playing", not from play(): decoding can take a moment, and
    // a 1-second clip that loses 300ms of it to a cold start is not a clip.
    this.audio.addEventListener("playing", () => {
      clearTimeout(this.timer);
      if (this.pending > 0) {
        this.timer = window.setTimeout(
          () => this.audio.pause(),
          this.pending * 1000,
        );
      }
    });
  }

  get loaded(): boolean {
    return this.url !== "";
  }

  get playing(): boolean {
    return !this.audio.paused;
  }

  get position(): number {
    return this.audio.currentTime;
  }

  /** `start`: the second it plays from. */
  load(blob: Blob | null, start = 0): void {
    this.stop();
    if (this.url) URL.revokeObjectURL(this.url);
    this.start = start;
    this.url = blob ? URL.createObjectURL(blob) : "";
    this.audio.src = this.url;
  }

  /** From its start, for `seconds` (0 = to the end). */
  play(seconds: number): void {
    if (!this.url) return;
    this.audio.currentTime = this.start;
    this.run(seconds);
  }

  /** From wherever it stopped, for `seconds` more (0 = to the end). */
  more(seconds: number): void {
    if (!this.url) return;
    this.run(seconds);
  }

  private run(seconds: number): void {
    clearTimeout(this.timer);
    this.pending = seconds;
    void this.audio.play();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.audio.pause();
  }

  private stopped(): void {
    clearTimeout(this.timer);
    this.onState(false);
  }

  destroy(): void {
    this.load(null);
  }
}
