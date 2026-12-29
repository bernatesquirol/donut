import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { dropDraft } from "../admin/useShow";
import { loadConfig } from "../config";
import { link } from "../router";
import { publicWinners } from "../show/ask";
import { copyClips, deleteClips } from "../show/audio";
import { createDb, paths, type Db } from "../show/db";
import { copyPhotos } from "../show/photos";
import {
  listShows,
  loadShow,
  openRun,
  saveControl,
  saveShow,
  type ShowSummary,
} from "../show/store";
import {
  GAME_LABEL,
  newControl,
  type Control,
  type GameKind,
  type Player,
  type Show,
} from "../show/types";
import { SAMPLE_POINTS, SAMPLE_PUBLIC, sampleShow, TRIAL_ID } from "./sample";

type Pick = GameKind | "logo" | "lobby" | "scores" | "winner" | "publicWinner";

const PICKS: [Pick, string][] = [
  ["lobby", "Entrada · QR"],
  ["logo", "Logo"],
  ["spelling", GAME_LABEL.spelling],
  ["song", GAME_LABEL.song],
  ["quote", GAME_LABEL.quote],
  ["donut", GAME_LABEL.donut],
  ["scores", "Recompte final"],
  ["winner", "Guanyador"],
  ["publicWinner", "Guanyador del públic"],
];

const HOW: Record<Pick, string> = {
  logo: "El que es veu abans de començar.",
  lobby: "Escriu un nom al mòbil i surt a la pantalla gran.",
  spelling:
    "Prem «Comodí del públic» als controls, respon amb el mòbil i mostra el resultat.",
  song: "Algú posa la cançó; marca què ha encertat cadascú, el títol, l'artista o tots dos.",
  quote: "Tria què respon el concursant, o pregunta-ho al públic.",
  donut:
    "Clica els controls i fes servir les tecles que hi surten: P engega el temps, C és un encert, X un error i Espai és canvidemot.",
  scores: "La taula de punts, com surt al final.",
  winner: "El suspens, i el nom quan el mostres.",
  publicWinner:
    "El mateix per al públic. Si ningú no té punts, hi ha dos noms de mostra empatats.",
};

/** The trial's public is always in the same run. */
const TRIAL_CODE = "PROVA";

const SCREEN = "/screen?live.trial=on";
const PHONE = "/join?live.trial=on";
const controls = (id: string) =>
  `/admin?live.trial=on&show=${encodeURIComponent(id)}&tab=live`;

/** Which real session is being tried out here; nothing is the sample. */
const SESSION_KEY = "donut.trial.session";
/** Its copy in the trial. */
const COPY = `${TRIAL_ID}-`;
const trialId = (session: string) => (session ? COPY + session : TRIAL_ID);

/**
 * Route `/`: every page, and a trial of every game.
 *
 * The three frames are the real pages with `live.trial` on, so they share a
 * database of their own in this browser: no session has to exist, and the real
 * ones never notice. One of those can be tried out too: what is played is a
 * copy of it.
 */
export function StartApp() {
  const { db, real } = useMemo(() => {
    const config = loadConfig();
    config.live.trial = false;
    const real = createDb(config);
    config.live.trial = true;
    return { db: createDb(config), real };
  }, []);
  const [sessions, setSessions] = useState<ShowSummary[]>([]);
  /** What is on, once it is loaded. */
  const [session, setSession] = useState("");
  const [show, setShow] = useState<Show | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [pick, setPick] = useState<Pick>("lobby");
  /** The controls keep their own state: a new number loads them again. */
  const [round, setRound] = useState(0);

  /** One thing at a time: two starts at once would mix their sessions. */
  async function alone(job: () => Promise<void>): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await job();
    } catch (err) {
      console.warn("[start] failed", err);
      setNotice("Alguna cosa ha fallat. Torna-ho a provar.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function start(next: Pick, on = show): Promise<void> {
    if (!on) return;
    await place(db, on.id, next);
    setPick(next);
    setRound((n) => n + 1);
  }

  /** Bring a session in as it is now, or the sample, and put it on. */
  async function open(id: string, next: Pick, afresh: boolean): Promise<void> {
    setNotice("");
    let source: Show | null = null;
    if (id) {
      try {
        source = await loadShow(real, id);
        if (!source) setNotice("Aquesta sessió ja no existeix.");
      } catch (err) {
        console.warn("[start] session not loaded", err);
        setNotice("No he pogut carregar la sessió. Torna-ho a provar.");
      }
      // Keep what was on; with nothing on yet, the sample will do.
      if (!source && show) return;
    }
    // The controls go first, or they could write back what is replaced here.
    setShow(null);
    await new Promise((done) => setTimeout(done));

    const chosen = source ? id : "";
    if (afresh || source) await db.remove("donut-live");
    if (afresh && !source) {
      await db.remove(paths.show(TRIAL_ID));
      dropDraft(TRIAL_ID);
    }
    await dropCopies(db);
    let trial = source
      ? { ...source, id: trialId(id) }
      : await loadShow(db, TRIAL_ID);
    if (!trial) trial = sampleShow();
    await saveShow(db, trial);
    if (source) {
      await copyPhotos(real, id, db, trial.id).catch((err) =>
        console.warn("[start] photos not copied", err),
      );
      await copyClips(id, trial.id).catch((err) =>
        console.warn("[start] sounds not copied", err),
      );
    }
    localStorage.setItem(SESSION_KEY, chosen);
    setSession(chosen);
    setShow(trial);
    await start(plays(trial, next) ? next : "lobby", trial);
  }

  useEffect(() => listShows(real, setSessions), []);
  useEffect(() => {
    const last = localStorage.getItem(SESSION_KEY) ?? "";
    void alone(() => open(last, "lobby", false));
  }, []);

  const listed = !session || sessions.some((s) => s.id === session);

  return (
    <div class="start">
      <header class="start-top">
        <h1>El Donut</h1>
        <nav>
          <a href={link("/admin")}>Admin: sessions de veritat</a>
          <a href={link("/screen")}>Pantalla gran</a>
          <a href={link("/join")}>Públic</a>
          <a href={link("/donut")}>Donut sol</a>
          <a href={link("/creator")}>Creador de donuts</a>
        </nav>
      </header>

      <div class="start-picks">
        <label>
          <b>Sessió:</b>
          <select
            value={session}
            disabled={busy}
            onChange={(e) => {
              const select = e.currentTarget;
              const id = select.value;
              void alone(() => open(id, "lobby", false)).then(() => {
                // One that could not be loaded leaves the last one on.
                select.value = localStorage.getItem(SESSION_KEY) ?? "";
              });
            }}
          >
            <option value="">Exemple</option>
            {!listed && <option value={session}>{show?.title}</option>}
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {s.updatedAt.slice(0, 10)}
              </option>
            ))}
          </select>
        </label>
        <b>Prova:</b>
        {PICKS.map(([id, label]) => (
          <button
            key={id}
            class={`tab ${pick === id ? "selected" : ""}`}
            disabled={busy || !show || !plays(show, id)}
            onClick={() => void alone(() => start(id))}
          >
            {label}
          </button>
        ))}
        <button
          class="link"
          disabled={busy}
          onClick={() => void alone(() => open(session, pick, true))}
        >
          Esborra la prova i torna a començar
        </button>
      </div>
      <p class="muted start-how">
        {HOW[pick]}{" "}
        {session
          ? "És una còpia de la sessió: res del que facis aquí no la canvia."
          : "Tot queda en aquest navegador; no toca cap sessió."}
      </p>
      {notice && <p class="start-notice">{notice}</p>}

      {round > 0 && show && (
        <div class="start-frames">
          <Frame name="screen" title="Pantalla gran" path={SCREEN} />
          <Frame name="phone" title="Mòbil del públic" path={PHONE} />
          <Frame
            key={round}
            name="controls"
            title="Controls"
            path={controls(show.id)}
          />
        </div>
      )}
    </div>
  );
}

function Frame(props: { name: string; title: string; path: string }) {
  return (
    <section class={`start-${props.name}`}>
      <h2>
        {props.title}
        <a href={link(props.path)} target="_blank" rel="noreferrer">
          obre a part ↗
        </a>
      </h2>
      <iframe src={link(props.path)} title={props.title} allow="autoplay" />
    </section>
  );
}

/** Whether a session has what a button starts. */
function plays(show: Show, pick: Pick): boolean {
  return !(pick in GAME_LABEL) || show.order.some((i) => i.type === pick);
}

/** Copies of sessions tried out before: only the one on is kept. */
async function dropCopies(db: Db): Promise<void> {
  const shows = await db.get<Record<string, unknown>>(paths.shows());
  for (const id of Object.keys(shows ?? {})) {
    if (!id.startsWith(COPY)) continue;
    await db.remove(paths.show(id));
    await db.remove(paths.photos(id));
    await db.remove(paths.originals(id));
    dropDraft(id);
    await deleteClips(id).catch(() => undefined);
  }
}

/** Some points for the first game of each kind. */
function samplePoints(show: Show): Control["adjust"] {
  const out: Control["adjust"] = {};
  for (const kind of Object.keys(SAMPLE_POINTS) as GameKind[]) {
    const game = show.order.find((item) => item.type === kind);
    if (game) out[game.id] = SAMPLE_POINTS[kind];
  }
  return out;
}

/** Put the trial at the start of a game, whatever was going on in it. */
async function place(db: Db, id: string, pick: Pick): Promise<void> {
  const show = await loadShow(db, id);
  if (!show) throw new Error(`no trial ${id}`);
  const step = show.order.findIndex((item) => item.type === pick);
  const control: Control = {
    ...newControl(show, TRIAL_CODE),
    ...(pick === "logo" ||
    pick === "lobby" ||
    pick === "scores" ||
    pick === "winner" ||
    pick === "publicWinner"
      ? {
          scene: pick,
          adjust: pick === "logo" || pick === "lobby" ? {} : samplePoints(show),
        }
      : // A game can have been deleted from the trial's preparation.
        step >= 0 && { scene: "game", step }),
  };
  await sampleTie(db, pick === "publicWinner");
  await saveControl(db, control);
  await openRun(db, id);
}

/** Two made-up people in a tie, only while that step is on and needs them. */
async function sampleTie(db: Db, wanted: boolean): Promise<void> {
  for (const id of Object.keys(SAMPLE_PUBLIC))
    await db.remove(paths.player(TRIAL_CODE, id));
  if (!wanted) return;
  const players = await db.get<Record<string, Player>>(
    paths.players(TRIAL_CODE),
  );
  if (publicWinners(players).length) return;
  for (const [id, name] of Object.entries(SAMPLE_PUBLIC))
    await db.set(paths.player(TRIAL_CODE, id), {
      name,
      joinedAt: Date.now(),
      points: 5,
    });
}
