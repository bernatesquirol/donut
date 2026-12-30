import { Sfx, type Cue } from "../game/audio";
import { paths, type Db } from "./db";
import { SongPlayer, soundOf } from "./song";
import { shortId, type CueId, type Show, type SongItem } from "./types";

/**
 * The show's own sounds: right, wrong, ten seconds left, time up, claps. Each
 * is a synthesised one until the session has a file or a YouTube link for it.
 * They play on every admin page, whichever of them fired it: see `CueChannel`.
 */
export const CUES: { id: CueId; label: string; builtIn: Cue }[] = [
  { id: "correct", label: "Encert", builtIn: "correct" },
  { id: "wrong", label: "Error", builtIn: "wrong" },
  { id: "warning", label: "Queden 10 segons", builtIn: "warning" },
  { id: "timeup", label: "Temps esgotat", builtIn: "timeup" },
  { id: "applause", label: "Aplaudiments", builtIn: "applause" },
];

/** Seconds left when the warning sounds. */
export const WARN_AT = 10;

/** Longest a cue plays, unless the session says otherwise. */
export const CUE_SECONDS = 5;

/** A cue as a song, to share how songs are stored, picked and played. */
export function cueSong(show: Show, id: CueId): SongItem {
  const c = show.settings.cues?.[id];
  return {
    id: `cue-${id}`,
    title: CUES.find((x) => x.id === id)!.label,
    artist: "",
    year: "",
    blurb: "",
    seconds: c?.seconds ?? CUE_SECONDS,
    link: c?.link ?? "",
    start: c?.start ?? 0,
  };
}

export class CuePlayer {
  private sfx: Sfx;
  private players = new Map<CueId, SongPlayer>();
  private ready = new Set<CueId>();
  private silenced = new Set<CueId>();
  private seconds = new Map<CueId, number>();
  private generation = 0;

  constructor(volume: number) {
    this.sfx = new Sfx(volume);
  }

  /** `host`: where a cue's video goes, when it is one. */
  async load(
    show: Show,
    host: (id: CueId) => HTMLElement | null,
    onVideo: (ids: CueId[]) => void,
  ): Promise<void> {
    const generation = ++this.generation;
    this.silenced = new Set(
      CUES.map((c) => c.id).filter((id) => show.settings.cues?.[id]?.off),
    );
    const sounds = await Promise.all(
      CUES.map(({ id }) =>
        this.off(id) ? null : soundOf(show.id, cueSong(show, id)),
      ),
    );
    if (generation !== this.generation) return;
    this.ready.clear();
    onVideo(
      CUES.filter((_, i) => sounds[i]?.kind === "youtube").map((c) => c.id),
    );
    CUES.forEach(({ id }, i) => {
      this.seconds.set(id, cueSong(show, id).seconds);
      const el = host(id);
      if (!el || (!sounds[i] && !this.players.has(id))) return;
      let player = this.players.get(id);
      if (!player) {
        player = new SongPlayer(el);
        // A link that fails goes back to the built-in sound.
        player.onState = (state) => {
          if (state === "ready") this.ready.add(id);
          else this.ready.delete(id);
        };
        this.players.set(id, player);
      }
      player.load(sounds[i]);
    });
  }

  /** Switched off in the preparation. */
  off(id: CueId): boolean {
    return this.silenced.has(id);
  }

  /** The session has its own sound for this one, and it can play. */
  custom(id: CueId): boolean {
    return this.ready.has(id);
  }

  /** Browsers only let a page sound after a key or a click. */
  unlock(): void {
    this.sfx.unlock();
  }

  play(cue: Cue): void {
    // Kept for later, everything missed would sound at once on the first click.
    if (!canSound()) return;
    const id = CUES.find((c) => c.id === cue)?.id;
    if (id && this.off(id)) return;
    if (id) {
      // One at a time, but for the claps, which go over any other.
      for (const [other, p] of this.players)
        if (other === id || (other !== "applause" && id !== "applause"))
          p.stop();
      if (this.custom(id)) {
        this.players.get(id)!.play(this.seconds.get(id) ?? CUE_SECONDS);
        return;
      }
    }
    this.sfx.unlock();
    this.sfx.cue(cue);
  }

  destroy(): void {
    this.generation++;
    for (const p of this.players.values()) p.destroy();
    this.players.clear();
    this.ready.clear();
  }
}

/** Whether somebody has touched this page yet, without which it stays silent. */
export function canSound(): boolean {
  return navigator.userActivation?.hasBeenActive ?? true;
}

interface Fired {
  id: string;
  cue: Cue;
  /** Server time. */
  at: number;
}

/** Older than this it is no longer about what is happening: not played. */
const FRESH = 5000;
/** How many are sent together, so that two at once are not taken for one. */
const RECENT = 8;

/**
 * Fires a session's sounds in every admin page that follows it: here at once,
 * and in the others through the database.
 */
export class CueChannel {
  private seen = new Set<string>();
  private recent: Fired[] = [];
  private offset = 0;

  constructor(
    private db: Db,
    private showId: string,
    private play: (cue: Cue) => void,
  ) {}

  /** Returns the unsubscribe. */
  open(): () => void {
    void this.db.serverOffset().then((ms) => (this.offset = ms));
    let first = true;
    return this.db.on<Fired[]>(paths.cues(this.showId), (list) => {
      for (const { id, cue, at } of list ?? []) {
        if (this.seen.has(id)) continue;
        this.seen.add(id);
        // What was fired before this page was here has already been heard.
        if (!first && this.now() - at < FRESH) this.play(cue);
      }
      first = false;
    });
  }

  /** `id`: the same from every page that may fire this same one, to hear it once. */
  emit(cue: Cue, id = shortId("cue")): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.play(cue);
    this.recent = [...this.recent, { id, cue, at: this.now() }].slice(-RECENT);
    this.db
      .set(paths.cues(this.showId), this.recent)
      .catch((err) => console.warn("[cues] not sent", err));
  }

  private now(): number {
    return Date.now() + this.offset;
  }
}
