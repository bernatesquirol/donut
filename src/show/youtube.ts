/**
 * A YouTube video as a song clip, through YouTube's own embedded player —
 * the only way it allows. That means the video is on the admin's page while
 * it plays, it needs a connection, YouTube may put an advert in front, and
 * some owners forbid embedding altogether.
 */

export interface YouTubeLink {
  id: string;
  /** Seconds, from the link's own `t=`. */
  start: number;
}

/** Any of the shapes a YouTube link comes in, or null. */
export function parseYouTube(text: string): YouTubeLink | null {
  const raw = text.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const path = url.pathname.split("/").filter(Boolean);
  let id = "";
  if (host === "youtu.be") id = path[0] ?? "";
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = /^(embed|shorts|live|v)$/.test(path[0] ?? "")
      ? (path[1] ?? "")
      : (url.searchParams.get("v") ?? "");
  }
  if (!/^[\w-]{11}$/.test(id)) return null;
  return {
    id,
    start: seconds(url.searchParams.get("t") ?? url.searchParams.get("start")),
  };
}

/** "83", "83s", "1m23s", "1h2m3s". */
function seconds(t: string | null): number {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t ?? "");
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

// --- the embedded player ------------------------------------------------------

interface YTPlayer {
  cueVideoById(v: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}

interface YTApi {
  Player: new (el: HTMLElement, options: unknown) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const PLAYING = 1;
const BUFFERING = 3;
const CUED = 5;

/** How long a video may take to sound before we say it is not going to. */
const PATIENCE = 8000;

let api: Promise<YTApi> | null = null;

function loadApi(): Promise<YTApi> {
  api ??= new Promise<YTApi>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      // Not remembered, so the next try can work once the network is back.
      api = null;
      script.remove();
      reject(new Error("offline"));
    };
    document.head.append(script);
  });
  return api;
}

function explain(code: number): string {
  if (code === 101 || code === 150)
    return "El propietari no deixa reproduir aquest vídeo fora de YouTube. Busca'n un altre o carrega el fitxer.";
  if (code === 100) return "Aquest vídeo no existeix o és privat.";
  return `YouTube no pot reproduir aquest vídeo (error ${code}).`;
}

/** Same controls as `ClipPlayer`, over a video. */
export class YouTubePlayer {
  private player: YTPlayer | null = null;
  private booting: Promise<void> | null = null;
  private link: YouTubeLink | null = null;
  private dead = false;
  private timer = 0;
  /** Running from play() until it sounds. */
  private waiting = 0;
  /** What is left to play, in ms, or 0 for no limit. */
  private left = 0;
  /** When sound last started, or 0 while there is none. */
  private since = 0;

  playing = false;
  onState: (playing: boolean) => void = () => {};
  onReady: () => void = () => {};
  onError: (message: string) => void = () => {};

  constructor(private host: HTMLElement) {}

  load(link: YouTubeLink | null): void {
    this.stop();
    this.link = link;
    if (!link) return;
    if (this.player) return this.cue();
    this.booting ??= this.boot().catch(() => {
      this.booting = null;
      this.onError("No puc connectar amb YouTube. Hi ha internet?");
    });
  }

  private async boot(): Promise<void> {
    const yt = await loadApi();
    if (this.dead) return;
    // YouTube swaps the element it is given for its iframe.
    const el = document.createElement("div");
    this.host.replaceChildren(el);
    await new Promise<void>((resolve) => {
      const player = new yt.Player(el, {
        width: "100%",
        height: "100%",
        playerVars: { disablekb: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: () => {
            if (this.dead) return player.destroy();
            this.player = player;
            this.cue();
            resolve();
          },
          onStateChange: (e: { data: number }) => this.changed(e.data),
          onError: (e: { data: number }) => {
            this.pause();
            this.onError(explain(e.data));
          },
        },
      });
    });
    window.addEventListener("blur", this.unfocus);
  }

  /** A click on the video takes the keyboard with it; the show needs it back. */
  private unfocus = (): void => {
    setTimeout(() => {
      const frame = this.player?.getIframe();
      if (frame && document.activeElement === frame) {
        frame.blur();
        window.focus();
      }
    });
  };

  private cue(): void {
    if (this.link)
      this.player?.cueVideoById({
        videoId: this.link.id,
        startSeconds: this.link.start,
      });
  }

  private changed(state: number): void {
    if (state === CUED) return this.onReady();
    if (state === PLAYING) {
      clearTimeout(this.waiting);
      // Counted only while it sounds: a one-second clip cannot afford to
      // spend half of it loading.
      if (!this.since) this.since = performance.now();
      if (this.left > 0) {
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.pause(), this.left);
      }
      this.set(true);
      return;
    }
    this.hold();
    if (state !== BUFFERING) this.set(false);
  }

  /** Stop counting, keeping what is left. */
  private hold(): void {
    clearTimeout(this.timer);
    if (this.since && this.left > 0)
      this.left = Math.max(1, this.left - (performance.now() - this.since));
    this.since = 0;
  }

  private set(playing: boolean): void {
    if (this.playing === playing) return;
    this.playing = playing;
    this.onState(playing);
  }

  private pause(): void {
    clearTimeout(this.timer);
    clearTimeout(this.waiting);
    this.since = 0;
    this.left = 0;
    this.player?.pauseVideo();
    this.set(false);
  }

  play(seconds: number): void {
    if (!this.link || !this.player) return;
    this.player.seekTo(this.link.start, true);
    this.more(seconds);
  }

  more(seconds: number): void {
    clearTimeout(this.timer);
    this.left = seconds * 1000;
    // Already sounding: YouTube will not announce it again.
    this.since = 0;
    if (this.playing) this.changed(PLAYING);
    if (!this.playing) {
      clearTimeout(this.waiting);
      this.waiting = window.setTimeout(() => {
        this.pause();
        this.onError(
          "YouTube no arrenca. Torna-ho a provar, o carrega el fitxer.",
        );
      }, PATIENCE);
    }
    this.player?.playVideo();
  }

  stop(): void {
    if (this.player) this.pause();
  }

  destroy(): void {
    this.dead = true;
    clearTimeout(this.timer);
    clearTimeout(this.waiting);
    window.removeEventListener("blur", this.unfocus);
    this.player?.destroy();
    this.player = null;
    this.host.replaceChildren();
  }
}
