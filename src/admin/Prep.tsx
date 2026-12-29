import { useState } from "preact/hooks";
import { htmlToMarked, parseScript, renamePlayers } from "../show/parse";
import { newGame, SCHEMAS } from "../show/schema";
import {
  ASK_SECONDS,
  asksPublic,
  DONUT_SECONDS,
  GAME_LABEL,
  shortId,
  type GameItem,
  type GameKind,
  type OrderItem,
  type Show,
} from "../show/types";
import type { Db } from "../show/db";
import { usePhotos, WIFI } from "../show/photos";
import { CuesEditor } from "./CueSounds";
import { DonutEditor } from "./DonutEditor";
import { ItemsEditor, SettingsEditor } from "./ItemsEditor";
import { PhotoField } from "./PhotoField";
import { TextBlocks } from "./TextBlocks";
import type { SaveState } from "./useShow";
import { WifiField } from "./WifiField";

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
  db: Db;
  show: Show;
  onChange: (show: Show) => void;
  onSave: () => void;
  state: SaveState;
}) {
  const { show, onChange } = props;
  const photos = usePhotos(props.db, show.id);
  const [script, setScript] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);

  function interpret(): void {
    if (!script.trim()) return;
    const hasGames = show.order.some((i) => i.type !== "break");
    if (
      hasGames &&
      !confirm(
        "Vols substituir les proves d'aquesta sessió pel que has enganxat?",
      )
    ) {
      return;
    }
    const report = parseScript(script, show.players, show.title);
    setWarnings(report.warnings);
    onChange({
      ...show,
      title: show.title || report.show.title,
      // What the public may be asked is the session's, not the script's.
      order: report.show.order.map((item) => {
        const was = show.order.find((old) => old.type === item.type);
        if (item.type === "break" || !was || was.type === "break") return item;
        const next = { ...item };
        if (was.askSeconds !== undefined) next.askSeconds = was.askSeconds;
        if (was.asks !== undefined) next.asks = was.asks;
        return next;
      }),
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
    if (!confirm("Vols treure aquest element de l'ordre?")) return;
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
            <div key={i}>
              <label class="field">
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
              <PhotoField
                db={props.db}
                showId={show.id}
                seat={i}
                name={show.players[i]}
                photo={photos[i]}
              />
            </div>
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
          <label class="check">
            <input
              type="checkbox"
              checked={!!show.settings.swapSides}
              onChange={(e) =>
                onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    swapSides: e.currentTarget.checked,
                  },
                })
              }
            />
            Pantalla gran: intercanvia els costats (
            {show.players[1] || "el segon concursant"} a l'esquerra i{" "}
            {show.players[0] || "el primer"} a la dreta)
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
                    donutSeconds:
                      Number(e.currentTarget.value) || DONUT_SECONDS,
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
        <WifiField db={props.db} showId={show.id} picture={photos[WIFI]} />
        {show.order.some((item) => item.type !== "break") && (
          <>
            <h3>Preguntes al públic</h3>
            <p class="muted">
              Quines proves en poden fer, i els segons que té el públic per
              respondre (0: sense límit).
            </p>
            <div class="ask-provas">
              {show.order.map((item, i) => {
                if (item.type === "break") return null;
                const name = item.title || GAME_LABEL[item.type];
                const on = asksPublic(item);
                return (
                  <div class="row" key={item.id}>
                    <label class="check">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          setItem(i, {
                            ...item,
                            asks: e.currentTarget.checked,
                          })
                        }
                      />
                      {name}
                    </label>
                    <input
                      type="number"
                      class="num"
                      min={0}
                      disabled={!on}
                      aria-label={`Segons per respondre el públic: ${name}`}
                      value={item.askSeconds ?? ASK_SECONDS}
                      onInput={(e) =>
                        setItem(i, {
                          ...item,
                          askSeconds: Math.max(
                            0,
                            Math.round(Number(e.currentTarget.value) || 0),
                          ),
                        })
                      }
                    />
                    <span class="muted">segons</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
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
            Interpreta el guió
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
        <h2>Sons del programa</h2>
        <CuesEditor show={show} onChange={onChange} />
      </section>

      <section class="card">
        <h2>Afegeix a l'ordre</h2>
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
          Desa ara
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
        <ItemsEditor
          {...common}
          items={game.items}
          onChange={(items) => onChange({ ...game, items })}
        />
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
