import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { hasClips, matchFiles, saveClip, deleteClip } from "../show/audio";
import { htmlToMarked, parseScript, renamePlayers } from "../show/parse";
import { linkOf, SongPlayer, soundOf } from "../show/song";
import { newGame, SCHEMAS } from "../show/schema";
import {
  GAME_LABEL,
  shortId,
  type GameItem,
  type GameKind,
  type OrderItem,
  type Show,
  type SongGame,
  type SongItem,
} from "../show/types";
import { DonutEditor } from "./DonutEditor";
import { ItemsEditor, SettingsEditor } from "./ItemsEditor";
import { TextBlocks } from "./TextBlocks";
import type { SaveState } from "./useShow";

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "✓ Tot desat",
  pending: "Desant…",
  saving: "Desant…",
  failed:
    "No s'ha pogut desar. Ho torno a provar sol; de moment queda guardat en aquest navegador.",
  conflict: "Aturat: la sessió ha canviat des d'un altre lloc (mira a dalt).",
};

/**
 * Preparation: paste the script, check what was understood, fix what was
 * not, load the song clips. It saves itself.
 */
export function Prep(props: {
  show: Show;
  onChange: (show: Show) => void;
  onSave: () => void;
  state: SaveState;
}) {
  const { show, onChange } = props;
  const [script, setScript] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);

  function interpret(): void {
    if (!script.trim()) return;
    const hasGames = show.order.some((i) => i.type !== "break");
    if (
      hasGames &&
      !confirm("Substituir les proves d'aquesta sessió pel que has enganxat?")
    ) {
      return;
    }
    const report = parseScript(script, show.players, show.title);
    setWarnings(report.warnings);
    onChange({
      ...show,
      title: show.title || report.show.title,
      order: report.show.order,
      updatedAt: new Date().toISOString(),
    });
  }

  function onPaste(e: ClipboardEvent): void {
    const html = e.clipboardData?.getData("text/html");
    if (!html) return;
    e.preventDefault();
    const marked = htmlToMarked(html);
    const el = e.target as HTMLTextAreaElement;
    const next =
      el.value.slice(0, el.selectionStart) +
      marked +
      el.value.slice(el.selectionEnd);
    setScript(next);
  }

  function setItem(index: number, item: OrderItem): void {
    const order = [...show.order];
    order[index] = item;
    onChange({ ...show, order });
  }

  function move(index: number, delta: number): void {
    const order = [...show.order];
    const to = index + delta;
    if (to < 0 || to >= order.length) return;
    [order[index], order[to]] = [order[to], order[index]];
    onChange({ ...show, order });
  }

  function removeItem(index: number): void {
    if (!confirm("Treure aquest element de l'ordre?")) return;
    onChange({ ...show, order: show.order.filter((_, i) => i !== index) });
  }

  function addBreak(): void {
    onChange({
      ...show,
      order: [
        ...show.order,
        { type: "break", id: shortId("brk"), label: "Publicitat" },
      ],
    });
  }

  function addGame(type: GameKind): void {
    onChange({ ...show, order: [...show.order, newGame(type, show)] });
  }

  return (
    <div class="prep">
      <section class="card">
        <h2>Sessió</h2>
        <div class="grid2">
          <label class="field">
            <span>Títol</span>
            <input
              type="text"
              value={show.title}
              onInput={(e) =>
                onChange({ ...show, title: e.currentTarget.value })
              }
            />
          </label>
          <div />
          {[0, 1].map((i) => (
            <label class="field" key={i}>
              <span>Concursant {i === 0 ? "esquerra" : "dreta"}</span>
              <input
                type="text"
                value={show.players[i]}
                onInput={(e) => {
                  const players: [string, string] = [...show.players];
                  players[i] = e.currentTarget.value;
                  onChange(renamePlayers(show, players));
                }}
              />
            </label>
          ))}
        </div>
        <div class="row">
          <label class="check">
            <input
              type="checkbox"
              checked={show.settings.donutWrongHandsOver}
              onChange={(e) =>
                onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    donutWrongHandsOver: e.currentTarget.checked,
                  },
                })
              }
            />
            Donut: un error passa el torn (si no, «en cas d'errar, seguiu
            jugant»)
          </label>
        </div>
        <div class="row">
          <label class="field inline">
            <span>Segons del Donut</span>
            <input
              type="number"
              class="num"
              value={show.settings.donutSeconds}
              onInput={(e) =>
                onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    donutSeconds: Number(e.currentTarget.value) || 180,
                  },
                })
              }
            />
          </label>
          <label class="field inline">
            <span>Punts per encert del públic</span>
            <input
              type="number"
              class="num"
              value={show.settings.publicPoints}
              onInput={(e) =>
                onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    publicPoints: Number(e.currentTarget.value) || 0,
                  },
                })
              }
            />
          </label>
        </div>
      </section>

      <section class="card">
        <h2>Guió</h2>
        <p class="muted">
          Enganxa el guió sencer tal com és (des del Word o el PDF). Es
          reconeixen els títols PICALLETRES, ENDEVINA LA CANÇÓ, QUI HO HA DIT?,
          DONUT 1 / DONUT 2 i PUBLICITAT. Des del Word es conserva la negreta,
          que marca la resposta bona de «Qui ho ha dit?».
        </p>
        <textarea
          class="paste-box"
          rows={10}
          value={script}
          onPaste={onPaste}
          onInput={(e) => setScript(e.currentTarget.value)}
          placeholder="PICALLETRES&#10;1- Esbarzer: Planta arbustiva…"
        />
        <div class="row" style={{ marginTop: "10px" }}>
          <button class="primary" disabled={!script.trim()} onClick={interpret}>
            Interpretar el guió
          </button>
        </div>
        {warnings.length > 0 && (
          <ul class="warnings">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </section>

      {show.order.map((item, i) => (
        <section class="card" key={item.id}>
          <div class="row item-head">
            <h2 class="grow">
              {i + 1}.{" "}
              {item.type === "break" ? "Publicitat" : GAME_LABEL[item.type]}
            </h2>
            <button class="sm" onClick={() => move(i, -1)} disabled={i === 0}>
              ↑
            </button>
            <button
              class="sm"
              onClick={() => move(i, 1)}
              disabled={i === show.order.length - 1}
            >
              ↓
            </button>
            <button class="sm danger" onClick={() => removeItem(i)}>
              ✕
            </button>
          </div>
          {item.type === "break" && (
            <input
              type="text"
              value={item.label}
              onInput={(e) =>
                setItem(i, { ...item, label: e.currentTarget.value })
              }
            />
          )}
          {item.type !== "break" && (
            <GameEditor
              show={show}
              game={item}
              onChange={(g) => setItem(i, g)}
              onShow={onChange}
            />
          )}
        </section>
      ))}

      <section class="card">
        <h2>Afegir a l'ordre</h2>
        <div class="row">
          {(Object.keys(SCHEMAS) as GameKind[]).map((type) => (
            <button key={type} class="sm" onClick={() => addGame(type)}>
              + {GAME_LABEL[type]}
            </button>
          ))}
          <button class="sm" onClick={addBreak}>
            + Publicitat
          </button>
        </div>
      </section>

      <div class="savebar">
        <span class="muted grow">{SAVE_LABEL[props.state]}</span>
        <button
          class="primary"
          disabled={props.state !== "pending" && props.state !== "failed"}
          onClick={props.onSave}
        >
          Desar ara
        </button>
      </div>
    </div>
  );
}

/** A prova: its settings, then its questions, both drawn from its schema. */
function GameEditor(props: {
  show: Show;
  game: GameItem;
  onChange: (game: GameItem) => void;
  /** For what the donut shows but the whole session owns. */
  onShow: (show: Show) => void;
}) {
  const { show, game, onChange, onShow } = props;
  const schema = SCHEMAS[game.type];
  const common = {
    schema: schema.item,
    noun: schema.noun,
    players: show.players,
  };
  return (
    <div>
      <SettingsEditor
        schema={schema.settings}
        value={game}
        onChange={onChange}
      />
      <TextBlocks game={game} place="intro" onChange={onChange} />
      {game.type === "spelling" && (
        <ItemsEditor
          {...common}
          items={game.items}
          onChange={(items) => onChange({ ...game, items })}
        />
      )}
      {game.type === "quote" && (
        <ItemsEditor
          {...common}
          items={game.items}
          onChange={(items) => onChange({ ...game, items })}
        />
      )}
      {game.type === "song" && (
        <SongClips showId={show.id} game={game}>
          {(cell) => (
            <ItemsEditor
              {...common}
              items={game.items}
              onChange={(items) => onChange({ ...game, items })}
              extra={{ title: "Àudio", cell }}
            />
          )}
        </SongClips>
      )}
      {game.type === "donut" && (
        <DonutEditor
          game={game}
          players={show.players}
          seconds={show.settings.donutSeconds}
          onChange={onChange}
          onPlayers={(players) => onShow(renamePlayers(show, players))}
          onSeconds={(donutSeconds) =>
            onShow({ ...show, settings: { ...show.settings, donutSeconds } })
          }
        />
      )}
      <TextBlocks game={game} place="outro" onChange={onChange} />
    </div>
  );
}

/** The songs' audio, which lives in this browser and not in the show. */
function SongClips(props: {
  showId: string;
  game: SongGame;
  children: (cell: (song: SongItem) => ComponentChildren) => ComponentChildren;
}) {
  const { game, showId } = props;
  const [clips, setClips] = useState<Record<string, string>>({});
  const ids = game.items.map((s) => s.id).join(",");

  async function refresh(): Promise<void> {
    setClips(
      await hasClips(
        showId,
        game.items.map((s) => s.id),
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
    const matched = matchFiles([...files], game.items);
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
      <div class="row">
        <label class="file-button">
          Carregar àudios (tots alhora)
          <input
            type="file"
            accept="audio/*"
            multiple
            onChange={(e) => void dropAll(e.currentTarget.files)}
          />
        </label>
      </div>
      <p class="muted">
        Només sona l'ordinador de l'admin. Els enllaços de YouTube es desen amb
        la sessió; els fitxers es queden en aquest navegador i, si canvieu
        d'ordinador, s'han de tornar a carregar. Si una cançó té totes dues
        coses, sona el fitxer. Prova cada enllaç abans del programa: YouTube hi
        pot posar anuncis, i alguns vídeos no deixen sonar fora de la seva web.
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
                {on ? "■ Parar" : `▶ Provar ${song.seconds || ""} s`}
              </button>
            )}
            {file ? (
              <span class="ok" title={file}>
                ♪ {file.slice(0, 14)}{" "}
                <button
                  class="sm"
                  title="Treure el fitxer"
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
