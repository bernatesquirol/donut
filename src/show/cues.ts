import { Sfx, type Cue } from "../game/audio";
import { SongPlayer, soundOf } from "./song";
import type { CueId, Show, SongItem } from "./types";

/**
 * The show's own sounds: right, wrong, ten seconds left, time up. Each is a
 * synthesised one until the session has a file or a YouTube link for it.
 * Like the songs, they play on the admin's machine and nowhere else.
 */
export const CUES: { id: CueId; label: string; builtIn: Cue }[] = [
  { id: "correct", label: "Encert", builtIn: "correct" },
  { id: "wrong", label: "Error", builtIn: "wrong" },
  { id: "warning", label: "Queden 10 segons", builtIn: "warning" },
  { id: "timeup", label: "Temps esgotat", builtIn: "timeup" },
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

  play(id: CueId): void {
    if (this.off(id)) return;
    for (const p of this.players.values()) p.stop();
    if (this.custom(id)) {
      this.players.get(id)!.play(this.seconds.get(id) ?? CUE_SECONDS);
      return;
    }
    this.sfx.unlock();
    this.sfx.cue(CUES.find((c) => c.id === id)!.builtIn);
  }

  destroy(): void {
    this.generation++;
    for (const p of this.players.values()) p.destroy();
    this.players.clear();
    this.ready.clear();
  }
}
