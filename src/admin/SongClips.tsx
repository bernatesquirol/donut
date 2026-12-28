import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { deleteClip, hasClips, matchFiles, saveClip } from "../show/audio";
import { linkOf, SongPlayer, soundOf } from "../show/song";
import type { SongItem } from "../show/types";

/** The songs' audio, which lives in this browser and not in the show. */
export function SongClips(props: {
  showId: string;
  songs: SongItem[];
  /** Many files at once, matched by title. */
  bulk?: boolean;
  children: (cell: (song: SongItem) => ComponentChildren) => ComponentChildren;
}) {
  const { songs, showId } = props;
  const [clips, setClips] = useState<Record<string, string>>({});
  const ids = songs.map((s) => s.id).join(",");

  async function refresh(): Promise<void> {
    setClips(
      await hasClips(
        showId,
        songs.map((s) => s.id),
      ),
    );
  }
  useEffect(() => {
    void refresh();
  }, [showId, ids]);

  // Trying a song out, exactly as the show will play it.
  const video = useRef<HTMLDivElement>(null);
  const player = useRef<SongPlayer | null>(null);
  const [trying, setTrying] = useState<{
    id: string;
    video: boolean;
    playing: boolean;
    error: string;
  } | null>(null);

  useEffect(() => () => player.current?.destroy(), []);

  async function attempt(song: SongItem): Promise<void> {
    if (trying?.id === song.id && trying.playing) {
      player.current?.stop();
      return;
    }
    const sound = await soundOf(showId, song);
    if (!sound || !video.current) return;
    const sp = (player.current ??= new SongPlayer(video.current));
    sp.onPlaying = (playing) => setTrying((t) => t && { ...t, playing });
    sp.onState = (state, error) => {
      if (state === "ready") sp.play(song.seconds);
      setTrying((t) => t && { ...t, error });
    };
    setTrying({
      id: song.id,
      video: sound.kind === "youtube",
      playing: false,
      error: "",
    });
    sp.load(sound);
  }

  async function dropAll(files: FileList | null): Promise<void> {
    if (!files?.length) return;
    const matched = matchFiles([...files], songs);
    for (const { song, file } of matched) await saveClip(showId, song.id, file);
    const missed = files.length - matched.length;
    if (missed > 0) {
      alert(
        `${matched.length} fitxers assignats pel nom. ${missed} no coincideixen amb cap títol: assigna'ls a mà.`,
      );
    }
    await refresh();
  }

  async function one(songId: string, file: File | undefined): Promise<void> {
    if (!file) return;
    await saveClip(showId, songId, file);
    await refresh();
  }

  async function drop(songId: string): Promise<void> {
    await deleteClip(showId, songId);
    await refresh();
  }

  return (
    <div>
      {props.bulk && (
        <div class="row">
          <label class="file-button">
            Carrega els àudios (tots alhora)
            <input
              type="file"
              accept="audio/*"
              multiple
              onChange={(e) => void dropAll(e.currentTarget.files)}
            />
          </label>
        </div>
      )}
      <p class="muted">
        Només sona l'ordinador de l'admin. Els enllaços de YouTube es desen amb
        la sessió; els fitxers es queden en aquest navegador i, si canvies
        d'ordinador, s'han de tornar a carregar. Si hi ha totes dues coses, sona
        el fitxer. Prova cada enllaç abans del programa: YouTube hi pot posar
        anuncis, i alguns vídeos no deixen sonar fora de la seva web.
      </p>
      <div class="song-video" ref={video} hidden={!trying?.video} />
      {trying?.error && <p class="error">{trying.error}</p>}
      {props.children((song) => {
        const file = clips[song.id];
        const link = linkOf(song);
        const on = trying?.id === song.id && trying.playing;
        return (
          <div class="song-sound">
            {(file || link) && (
              <button class="sm" onClick={() => void attempt(song)}>
                {on ? "■ Atura" : `▶ Prova ${song.seconds || ""} s`}
              </button>
            )}
            {file ? (
              <span class="ok" title={file}>
                ♪ {file.slice(0, 14)}{" "}
                <button
                  class="sm"
                  title="Treu el fitxer"
                  onClick={() => void drop(song.id)}
                >
                  ✕
                </button>
              </span>
            ) : (
              <>
                {link && (
                  <span class="ok">
                    YouTube{link.start > 0 && ` · des de ${link.start} s`}
                  </span>
                )}
                {!link && song.link?.trim() && (
                  <span class="error">Enllaç no vàlid</span>
                )}
                <label class="file-button sm">
                  Fitxer…
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) =>
                      void one(song.id, e.currentTarget.files?.[0])
                    }
                  />
                </label>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
