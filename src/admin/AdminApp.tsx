import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { deviceLink, link } from "../router";
import { createDb, paths, type Current } from "../show/db";
import {
  deleteShow,
  followControl,
  listShows,
  newCode,
  openRun,
  publishStage,
  saveControl,
  saveShow,
  withCode,
  type ShowSummary,
} from "../show/store";
import { stageOf } from "../show/stage";
import {
  defaultSettings,
  newControl,
  shortId,
  type Control,
  type Player,
  type Show,
} from "../show/types";
import { Live } from "./Live";
import { Prep } from "./Prep";
import { ScreenSetup } from "./ScreenSetup";
import { dropDraft, useShow } from "./useShow";

const LAST_KEY = "donut.admin.show";

type Tab = "prep" | "screen" | "live";
const TABS: [Tab, string][] = [
  ["prep", "Preparació"],
  ["screen", "Pantalla"],
  ["live", "Directe"],
];

/**
 * Route `/admin`: prepare a session, fit the big screen, then run it.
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
  const [tab, setTab] = useState<Tab>(() => {
    const asked = new URLSearchParams(location.search).get("tab");
    return TABS.find(([id]) => id === asked)?.[0] ?? "prep";
  });
  const [selected, setSelected] = useState<string>(
    () =>
      new URLSearchParams(location.search).get("show") ??
      localStorage.getItem(LAST_KEY) ??
      "",
  );

  const draft = useShow(db, selected, shows);
  const { show } = draft;

  /** The game as saved, for its code. Directe keeps it. */
  const [control, setControl] = useState<Control | null>(null);
  const saved = useRef<Control | null>(null);
  useEffect(() => {
    saved.current = null;
    setControl(null);
    if (!selected) return;
    return followControl(db, selected, (c) => {
      saved.current = c;
      setControl(c);
    });
  }, [selected]);
  const switching = useRef(false);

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

  /** A new session is open from the start, and closes any other. */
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
    const control = newControl(fresh, await newCode(db, fresh.id));
    await saveControl(db, control);
    await publishStage(db, stageOf(fresh, control, 1));
    await openRun(db, fresh.id);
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

  /**
   * Open the session to the public, or close it. The game goes on as it was;
   * the public is out both ways, because opening gives it another code.
   */
  async function toggle(): Promise<void> {
    if (!show || switching.current) return;
    switching.current = true;
    try {
      let code = "";
      if (isOpen) {
        const inside = await db.get<Record<string, Player>>(
          paths.players(control!.code),
        );
        const count = Object.keys(inside ?? {}).length;
        if (
          count &&
          !confirm(
            `Vols tancar la sessió? Hi ha ${count} del públic: sortiran tots i perdran els punts. Els dels concursants es queden.`,
          )
        )
          return;
      } else {
        if (draft.state !== "saved") await draft.save();
        code = await newCode(db, show.id);
      }
      const next = withCode(saved.current ?? newControl(show), code);
      await saveControl(db, next);
      await publishStage(db, stageOf(show, next, Date.now()));
      if (code) await openRun(db, show.id);
    } finally {
      switching.current = false;
    }
  }

  const also = trial ? "?live.trial=on" : "";
  /** Inside the start page, which has its own way of changing game. */
  const framed = trial && window.self !== window.top;
  /** The screens are following it, open to the public or not. */
  const onScreen = !!show && current?.showId === show.id;
  const isOpen = onScreen && !!control?.code;

  return (
    <div class={`admin ${framed ? "framed" : ""}`}>
      <header class="admin-top">
        {show && (
          <div class={`session-switch ${isOpen ? "on" : ""}`}>
            <span>
              {isOpen ? `● SESSIÓ OBERTA · ${control!.code}` : "SESSIÓ TANCADA"}
            </span>
            <button
              class={isOpen ? "" : "primary"}
              onClick={() => void toggle()}
            >
              {isOpen ? "Tanca-la" : "Obre-la"}
            </button>
          </div>
        )}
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
            {TABS.map(([id, label]) => (
              <button
                key={id}
                class={`tab ${tab === id ? "selected" : ""}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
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
            db={db}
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
      {show && tab === "screen" && (
        <ScreenSetup
          key={show.id}
          db={db}
          show={show}
          onChange={draft.change}
          isOpen={onScreen}
        />
      )}
      {show && tab === "live" && (
        <>
          {draft.state === "failed" && (
            <div class="card warn">
              No he pogut desar la preparació. Ho torno a provar sol.
            </div>
          )}
          <Live
            key={show.id}
            db={db}
            show={show}
            onShow={draft.change}
            isOpen={onScreen}
            framed={framed}
          />
        </>
      )}
    </div>
  );
}
