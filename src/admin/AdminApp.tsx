import { useEffect, useMemo, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { deviceLink, link } from "../router";
import { createDb, paths, type Current } from "../show/db";
import {
  deleteShow,
  listShows,
  saveShow,
  type ShowSummary,
} from "../show/store";
import { defaultSettings, shortId, type Show } from "../show/types";
import { Live } from "./Live";
import { Prep } from "./Prep";
import { dropDraft, useShow } from "./useShow";

const LAST_KEY = "donut.admin.show";

/**
 * Route `/admin`: prepare a session, then run it.
 *
 * A session (a `Show`) is saved to the database. Opening it points
 * `donut-live/current` at it, and every big screen and phone that is
 * connected follows — nobody needs a different link per episode.
 */
export function AdminApp() {
  const { db, trial } = useMemo(() => {
    const config = loadConfig();
    return { db: createDb(config), trial: config.live.trial };
  }, []);
  const [shows, setShows] = useState<ShowSummary[]>([]);
  const [current, setCurrent] = useState<Current | null>(null);
  const [tab, setTab] = useState<"prep" | "live">(() =>
    new URLSearchParams(location.search).get("tab") === "live"
      ? "live"
      : "prep",
  );
  const [selected, setSelected] = useState<string>(
    () =>
      new URLSearchParams(location.search).get("show") ??
      localStorage.getItem(LAST_KEY) ??
      "",
  );

  const draft = useShow(db, selected, shows);
  const { show } = draft;

  useEffect(() => listShows(db, setShows), []);
  useEffect(() => db.on<Current>(paths.current(), setCurrent), []);

  // Buttons keep focus after a click, and then Space or Enter — the donut's
  // and the games' main keys — would press them again.
  useEffect(() => {
    const blur = (e: MouseEvent) =>
      (e.target as HTMLElement)?.closest?.("button")?.blur();
    document.addEventListener("click", blur);
    return () => document.removeEventListener("click", blur);
  }, []);

  useEffect(() => {
    if (selected && !trial) localStorage.setItem(LAST_KEY, selected);
  }, [selected]);

  function select(id: string): void {
    draft.flush();
    setSelected(id);
  }

  async function create(): Promise<void> {
    const now = new Date().toISOString();
    const fresh: Show = {
      id: shortId("show"),
      title: "El Donut",
      createdAt: now,
      updatedAt: now,
      players: ["Concursant 1", "Concursant 2"],
      order: [],
      settings: defaultSettings(),
    };
    await saveShow(db, fresh);
    select(fresh.id);
    setTab("prep");
  }

  async function remove(): Promise<void> {
    if (!show || !confirm(`Vols esborrar la sessió «${show.title}»?`)) return;
    const { id } = show;
    setSelected("");
    await draft.settled();
    await deleteShow(db, id);
    dropDraft(id);
  }

  async function open(): Promise<void> {
    if (!show) return;
    if (draft.state !== "saved") await draft.save();
    await db.set(paths.current(), { showId: show.id, openedAt: Date.now() });
  }

  const also = trial ? "?live.trial=on" : "";
  /** Inside the start page, which has its own way of changing game. */
  const framed = trial && window.self !== window.top;
  const isOpen = !!show && current?.showId === show.id;

  return (
    <div class={`admin ${framed ? "framed" : ""}`}>
      <header class="admin-top">
        <h1>El Donut · Admin</h1>
        <select
          value={selected}
          onChange={(e) => select(e.currentTarget.value)}
        >
          <option value="">— tria una sessió —</option>
          {shows.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.updatedAt.slice(0, 10)}
              {current?.showId === s.id ? " · OBERTA" : ""}
            </option>
          ))}
        </select>
        <button onClick={() => void create()}>+ Nova sessió</button>
        {show && (
          <nav class="tabs">
            <button
              class={`tab ${tab === "prep" ? "selected" : ""}`}
              onClick={() => setTab("prep")}
            >
              Preparació
            </button>
            <button
              class={`tab ${tab === "live" ? "selected" : ""}`}
              onClick={() => setTab("live")}
            >
              Directe
            </button>
          </nav>
        )}
        <span class="grow" />
        <a href={link("/screen" + also)} target="_blank" rel="noreferrer">
          Pantalla gran ↗
        </a>
        <a href={link("/join" + also)} target="_blank" rel="noreferrer">
          Públic ↗
        </a>
        <span class="muted">
          {trial
            ? "PROVA"
            : db.kind === "local"
              ? "LOCAL (sense Firebase)"
              : "Firebase"}
        </span>
      </header>

      {!show && (
        <div class="card empty">
          <p>
            Tria una sessió o crea'n una de nova. A la preparació hi enganxes el
            guió.
          </p>
          <p class="muted">
            Enllaç per al públic: <code>{deviceLink("/join")}</code>
          </p>
        </div>
      )}

      {show && draft.state === "conflict" && (
        <div class="card warn">
          Aquesta sessió s'ha canviat des d'un altre lloc mentre l'editaves. No
          desaré res fins que triïs.
          <div class="row" style={{ marginTop: "10px" }}>
            <button
              class="sm"
              onClick={() => {
                if (
                  confirm(
                    "Perdràs els canvis que has fet aquí. Vols continuar?",
                  )
                )
                  draft.takeTheirs();
              }}
            >
              Carrega l'altra versió
            </button>
            <button class="sm" onClick={draft.keepMine}>
              Queda't la meva
            </button>
          </div>
        </div>
      )}

      {show && tab === "prep" && (
        <>
          <Prep
            show={show}
            onChange={draft.change}
            onSave={() => void draft.save()}
            state={draft.state}
          />
          <div class="row danger-zone">
            <button class="sm danger" onClick={() => void remove()}>
              Esborra aquesta sessió
            </button>
          </div>
        </>
      )}
      {show && tab === "live" && (
        <>
          {draft.state === "failed" && (
            <div class="card warn">
              No he pogut desar la preparació. Ho torno a provar sol.
            </div>
          )}
          <Live
            db={db}
            show={show}
            isOpen={isOpen}
            onOpen={() => void open()}
          />
        </>
      )}
    </div>
  );
}
