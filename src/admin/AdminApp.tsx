import { useEffect, useMemo, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { absoluteLink, link } from "../router";
import { createDb, paths, type Current } from "../show/db";
import {
  deleteShow,
  listShows,
  loadShow,
  saveShow,
  type ShowSummary,
} from "../show/store";
import { defaultSettings, shortId, type Show } from "../show/types";
import { Live } from "./Live";
import { Prep } from "./Prep";

const LAST_KEY = "donut.admin.show";

/**
 * Route `/admin`: prepare a session, then run it.
 *
 * A session (a `Show`) is saved to the database. Opening it points
 * `donut-live/current` at it, and every big screen and phone that is
 * connected follows — nobody needs a different link per episode.
 */
export function AdminApp() {
  const db = useMemo(() => createDb(loadConfig()), []);
  const [shows, setShows] = useState<ShowSummary[]>([]);
  const [current, setCurrent] = useState<Current | null>(null);
  const [show, setShow] = useState<Show | null>(null);
  const [savedJson, setSavedJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"prep" | "live">("prep");
  const [selected, setSelected] = useState<string>(
    () =>
      new URLSearchParams(location.search).get("show") ??
      localStorage.getItem(LAST_KEY) ??
      "",
  );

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
    if (!selected) {
      setShow(null);
      return;
    }
    localStorage.setItem(LAST_KEY, selected);
    let cancelled = false;
    void loadShow(db, selected).then((s) => {
      if (cancelled) return;
      setShow(s);
      setSavedJson(s ? JSON.stringify(s) : "");
    });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const dirty = !!show && JSON.stringify(show) !== savedJson;

  async function save(): Promise<void> {
    if (!show) return;
    setSaving(true);
    const next = { ...show, updatedAt: new Date().toISOString() };
    await saveShow(db, next);
    setShow(next);
    setSavedJson(JSON.stringify(next));
    setSaving(false);
  }

  async function create(): Promise<void> {
    if (dirty && !confirm("Hi ha canvis sense desar. Continuar igualment?"))
      return;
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
    setSelected(fresh.id);
    setTab("prep");
  }

  async function remove(): Promise<void> {
    if (!show || !confirm(`Esborrar la sessió «${show.title}»?`)) return;
    await deleteShow(db, show.id);
    setSelected("");
  }

  async function open(): Promise<void> {
    if (!show) return;
    if (dirty) await save();
    await db.set(paths.current(), { showId: show.id, openedAt: Date.now() });
  }

  const isOpen = !!show && current?.showId === show.id;

  return (
    <div class="admin">
      <header class="admin-top">
        <h1>El Donut · Admin</h1>
        <select
          value={selected}
          onChange={(e) => {
            if (
              dirty &&
              !confirm("Hi ha canvis sense desar. Canviar de sessió igualment?")
            ) {
              e.currentTarget.value = selected;
              return;
            }
            setSelected(e.currentTarget.value);
          }}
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
        <a href={link("/screen")} target="_blank" rel="noreferrer">
          Pantalla gran ↗
        </a>
        <a href={link("/join")} target="_blank" rel="noreferrer">
          Públic ↗
        </a>
        <span class="muted">
          {db.kind === "local" ? "LOCAL (sense Firebase)" : "Firebase"}
        </span>
      </header>

      {!show && (
        <div class="card empty">
          <p>
            Tria una sessió o crea'n una de nova. A la preparació hi enganxes el
            guió.
          </p>
          <p class="muted">
            Enllaç per al públic: <code>{absoluteLink("/join")}</code>
          </p>
        </div>
      )}

      {show && tab === "prep" && (
        <>
          <Prep
            show={show}
            onChange={setShow}
            onSave={() => void save()}
            dirty={dirty}
            saving={saving}
          />
          <div class="row danger-zone">
            <button class="sm danger" onClick={() => void remove()}>
              Esborrar aquesta sessió
            </button>
          </div>
        </>
      )}
      {show && tab === "live" && (
        <>
          {dirty && (
            <div class="card warn">
              Hi ha canvis de preparació sense desar.{" "}
              <button class="sm primary" onClick={() => void save()}>
                Desar
              </button>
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
