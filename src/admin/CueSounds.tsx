import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { CUES, CuePlayer, cueSong } from "../show/cues";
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

/**
 * Directe: the player, and the boxes YouTube needs on the page to sound.
 * `drawn`: the view is on the page, so there is somewhere to put them.
 */
export function useCues(show: Show, drawn: boolean) {
  const player = useMemo(() => new CuePlayer(loadConfig().game.volume), []);
  const boxes = useRef<Partial<Record<CueId, HTMLDivElement | null>>>({});
  const [videos, setVideos] = useState<CueId[]>([]);

  useEffect(() => () => player.destroy(), []);
  useEffect(() => {
    if (!drawn) return;
    void player.load(show, (id) => boxes.current[id] ?? null, setVideos);
  }, [drawn, show.id, JSON.stringify(show.settings.cues ?? {})]);

  const view = (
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
  return { player, view };
}
