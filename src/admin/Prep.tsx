import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { hasClips, matchFiles, saveClip, deleteClip } from "../show/audio";
import { htmlToMarked, parseScript, renamePlayers } from "../show/parse";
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

/**
 * Preparation: paste the script, check what was understood, fix what was
 * not, load the song clips, save.
 */
export function Prep(props: {
  show: Show;
  onChange: (show: Show) => void;
  onSave: () => void;
  dirty: boolean;
  saving: boolean;
}) {
  const { show, onChange } = props;
  const [script, setScript] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  /** Ids of the proves open for editing; the rest are shown to be read. */
  const [editing, setEditing] = useState<string[]>([]);

  function edit(id: string, on: boolean): void {
    setEditing((ids) => [...ids.filter((x) => x !== id), ...(on ? [id] : [])]);
  }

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
    const game = newGame(type, show);
    onChange({ ...show, order: [...show.order, game] });
    edit(game.id, true);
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
            {item.type !== "break" && (
              <button
                class={editing.includes(item.id) ? "sm primary" : "sm"}
                onClick={() => edit(item.id, !editing.includes(item.id))}
              >
                {editing.includes(item.id) ? "✓ Fet" : "✎ Editar"}
              </button>
            )}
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
              editing={editing.includes(item.id)}
              onEdit={() => edit(item.id, true)}
              onChange={(g) => setItem(i, g)}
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
        <span class="muted grow">
          {props.saving
            ? "Desant…"
            : props.dirty
              ? "Canvis sense desar"
              : "Desat"}
        </span>
        <button
          class="primary"
          disabled={!props.dirty || props.saving}
          onClick={props.onSave}
        >
          Desar la sessió
        </button>
      </div>
    </div>
  );
}

/** A prova: its settings, then its questions, both drawn from its schema. */
function GameEditor(props: {
  show: Show;
  game: GameItem;
  editing: boolean;
  onEdit: () => void;
  onChange: (game: GameItem) => void;
}) {
  const { show, game, editing, onEdit, onChange } = props;
  const schema = SCHEMAS[game.type];
  const common = {
    schema: schema.item,
    noun: schema.noun,
    players: show.players,
    editing,
    onEdit,
  };
  return (
    <div>
      <SettingsEditor
        schema={schema.settings}
        value={game}
        editing={editing}
        onChange={onChange}
      />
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
          editing={editing}
          onEdit={onEdit}
          onChange={onChange}
        />
      )}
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
        Els àudios es guarden en aquest navegador (només sona l'ordinador de
        l'admin). Si canvieu d'ordinador, torneu-los a carregar.
      </p>
      {props.children((song) =>
        clips[song.id] ? (
          <span class="ok" title={clips[song.id]}>
            ♪ {clips[song.id].slice(0, 18)}{" "}
            <button class="sm" onClick={() => void drop(song.id)}>
              ✕
            </button>
          </span>
        ) : (
          <label class="file-button sm">
            Triar…
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => void one(song.id, e.currentTarget.files?.[0])}
            />
          </label>
        ),
      )}
    </div>
  );
}
