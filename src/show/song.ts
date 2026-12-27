import { ClipPlayer, loadClip } from "./audio";
import type { SongItem } from "./types";
import { parseYouTube, YouTubePlayer, type YouTubeLink } from "./youtube";

/** Where a song's sound comes from. */
export type Sound =
  | { kind: "file"; name: string; blob: Blob; start: number }
  | { kind: "youtube"; link: YouTubeLink };

/** A song's video, starting where the song says or else where its link does. */
export function linkOf(song: SongItem): YouTubeLink | null {
  const link = parseYouTube(song.link ?? "");
  return link && { ...link, start: song.start || link.start };
}

/**
 * The file if this machine has one, else the video. In that order because a
 * file plays at once, without a connection and without adverts.
 */
export async function soundOf(
  showId: string,
  song: SongItem,
): Promise<Sound | null> {
  const clip = await loadClip(showId, song.id).catch(() => undefined);
  if (clip) return { kind: "file", ...clip, start: song.start ?? 0 };
  const link = linkOf(song);
  return link && { kind: "youtube", link };
}

export type SoundState = "none" | "loading" | "ready" | "error";

/**
 * Plays a song wherever it comes from: from its start, for so many seconds,
 * and then stops on its own. `host` is where a video goes when there is one.
 */
export class SongPlayer {
  private file = new ClipPlayer();
  private video: YouTubePlayer | null = null;
  private active: ClipPlayer | YouTubePlayer | null = null;

  onPlaying: (playing: boolean) => void = () => {};
  onState: (state: SoundState, message: string) => void = () => {};

  constructor(private host: HTMLElement) {
    this.file.onState = (p) => this.onPlaying(p);
  }

  get playing(): boolean {
    return this.active?.playing ?? false;
  }

  load(sound: Sound | null): void {
    this.stop();
    this.active = null;
    this.file.load(null);
    if (sound?.kind !== "youtube") this.video?.load(null);
    if (!sound) return this.onState("none", "");
    if (sound.kind === "file") {
      this.file.load(sound.blob, sound.start);
      this.active = this.file;
      return this.onState("ready", "");
    }
    if (!this.video) {
      const video = new YouTubePlayer(this.host);
      video.onState = (p) => this.onPlaying(p);
      video.onReady = () => {
        if (this.active === video) this.onState("ready", "");
      };
      video.onError = (message) => {
        if (this.active === video) this.onState("error", message);
      };
      this.video = video;
    }
    this.active = this.video;
    this.onState("loading", "");
    this.video.load(sound.link);
  }

  /** From its start, for `seconds` (0 = to the end). */
  play(seconds: number): void {
    this.active?.play(seconds);
  }

  /** From wherever it stopped, for `seconds` more (0 = to the end). */
  more(seconds: number): void {
    this.active?.more(seconds);
  }

  stop(): void {
    this.active?.stop();
  }

  destroy(): void {
    this.file.destroy();
    this.video?.destroy();
  }
}
