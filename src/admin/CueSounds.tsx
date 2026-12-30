import { useEffect, useMemo, useReducer, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import type { Cue } from "../game/audio";
import { CLIPS_EVENT } from "../show/audio";
import { canSound, CueChannel, CuePlayer, CUES, cueSong } from "../show/cues";
import type { Db } from "../show/db";
import { followShow } from "../show/store";
import type { CueId, CueSound, Show } from "../show/types";
import { SongClips } from "./SongClips";

/** Preparation: which sound each cue has. */
export function CuesEditor(props: {
  show: Show;
  onChange: (show: Show) => void;
}) {
  const { show } = props;
  // Never loaded with the session's sounds, so it plays the built-in ones.
  const builtIn = useMemo(() => new CuePlayer(loadConfig().game.volume), []);

  function set(id: CueId, patch: CueSound): void {
    const cues = show.settings.cues ?? {};
    props.onChange({
      ...show,
      settings: {
        ...show.settings,
        cues: { ...cues, [id]: { ...cues[id], ...patch } },
      },
    });
  }

  const songs = CUES.map((c) => cueSong(show, c.id));
  return (
    <SongClips showId={show.id} songs={songs}>
      {(cell) => (
        <table class="items cues">
          <thead>
            <tr>
              <th>So</th>
              <th>YouTube</th>
              <th>Comença al segon</th>
              <th>Màx. seg.</th>
              <th>Àudio</th>
            </tr>
          </thead>
          <tbody>
            {CUES.map(({ id, label }, i) => (
              <tr key={id}>
                <td>
                  <label class="check">
                    <input
                      type="checkbox"
                      title="Sona durant el programa"
                      checked={!show.settings.cues?.[id]?.off}
                      onChange={(e) =>
                        set(id, { off: !e.currentTarget.checked })
                      }
                    />
                    {label}
                  </label>{" "}
                  <button
                    class="sm"
                    title="El que sona si no n'hi poses cap"
                    onClick={() => builtIn.play(id)}
                  >
                    ▶ Per defecte
                  </button>
                </td>
                <td>
                  <input
                    type="text"
                    placeholder="Enllaç"
                    value={songs[i].link}
                    onInput={(e) => set(id, { link: e.currentTarget.value })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    class="num"
                    min={0}
                    value={songs[i].start}
                    onInput={(e) =>
                      set(id, { start: positive(e.currentTarget.value) })
                    }
                  />
                </td>
                <td>
                  <input
                    type="number"
                    class="num"
                    min={0}
                    title="0: sencer"
                    value={songs[i].seconds}
                    onInput={(e) =>
                      set(id, { seconds: positive(e.currentTarget.value) })
                    }
                  />
                </td>
                <td>{cell(songs[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SongClips>
  );
}

function positive(value: string): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

/** Fires a sound in every admin page. `id`: see `CueChannel.emit`. */
export type Emit = (cue: Cue, id?: string) => void;

/**
 * The admin's sounds, whatever tab is on: those of the session selected here,
 * and those of the one on the big screen if it is another.
 */
export function useSounds(db: Db, show: Show | null, openId: string) {
  const channels = useRef(new Map<string, CueChannel>());
  const [open, setOpen] = useState<Show | null>(null);
  const otherId = show && openId === show.id ? "" : openId;
  useEffect(() => {
    setOpen(null);
    if (otherId) return followShow(db, otherId, setOpen);
  }, [otherId]);

  const heard = [show, open?.id === show?.id ? null : open];
  const emit: Emit = (cue, id) => {
    if (show) channels.current.get(show.id)?.emit(cue, id);
  };
  const view = heard.map(
    (s) =>
      s && <Speaker key={s.id} db={db} show={s} channels={channels.current} />,
  );
  return { emit, view };
}

/** Plays one session's sounds, in the boxes YouTube needs on the page. */
function Speaker(props: {
  db: Db;
  show: Show;
  channels: Map<string, CueChannel>;
}) {
  const { db, show, channels } = props;
  const player = useMemo(() => new CuePlayer(loadConfig().game.volume), []);
  const boxes = useRef<Partial<Record<CueId, HTMLDivElement | null>>>({});
  const [videos, setVideos] = useState<CueId[]>([]);
  const [clips, changed] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const channel = new CueChannel(db, show.id, (cue) => player.play(cue));
    channels.set(show.id, channel);
    const close = channel.open();
    const unlock = () => player.unlock();
    const reload = () => changed(0);
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock, true);
    window.addEventListener(CLIPS_EVENT, reload);
    return () => {
      close();
      channels.delete(show.id);
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      window.removeEventListener(CLIPS_EVENT, reload);
      player.destroy();
    };
  }, []);
  useEffect(() => {
    void player.load(show, (id) => boxes.current[id] ?? null, setVideos);
  }, [clips, JSON.stringify(show.settings.cues ?? {})]);

  return (
    <section class="card" hidden={!videos.length}>
      <h2>Sons de YouTube</h2>
      <div class="cue-videos">
        {CUES.map(({ id, label }) => (
          <div key={id} hidden={!videos.includes(id)}>
            <span class="muted">{label}</span>
            <div
              class="cue-video"
              ref={(el) => {
                boxes.current[id] = el;
              }}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Until somebody clicks on a page, browsers keep it silent. */
export function SoundWarning() {
  const [ok, setOk] = useState(canSound);
  useEffect(() => {
    if (ok) return;
    const look = () => setOk(canSound());
    window.addEventListener("click", look, true);
    window.addEventListener("keydown", look, true);
    return () => {
      window.removeEventListener("click", look, true);
      window.removeEventListener("keydown", look, true);
    };
  }, [ok]);
  if (ok) return null;
  return (
    <button
      class="primary"
      title="El navegador no deixa sonar una pàgina fins que hi cliques"
    >
      🔇 Clica per activar el so
    </button>
  );
}
