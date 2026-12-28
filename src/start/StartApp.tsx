import { useEffect, useMemo, useState } from "preact/hooks";
import { dropDraft } from "../admin/useShow";
import { loadConfig } from "../config";
import { link } from "../router";
import { publicWinners } from "../show/ask";
import { createDb, paths, type Db } from "../show/db";
import { loadShow, saveControl, saveShow } from "../show/store";
import {
  GAME_LABEL,
  newControl,
  type Control,
  type GameKind,
  type Player,
} from "../show/types";
import { SAMPLE_POINTS, SAMPLE_PUBLIC, sampleShow, TRIAL_ID } from "./sample";

type Pick = GameKind | "lobby" | "scores" | "winner" | "publicWinner";

const PICKS: [Pick, string][] = [
  ["lobby", "Inici · QR"],
  ["spelling", GAME_LABEL.spelling],
  ["song", GAME_LABEL.song],
  ["quote", GAME_LABEL.quote],
  ["donut", GAME_LABEL.donut],
  ["scores", "Recompte final"],
  ["winner", "Guanyador"],
  ["publicWinner", "Guanyador del públic"],
];

const HOW: Record<Pick, string> = {
  lobby: "Escriu un nom al mòbil i surt a la pantalla gran.",
  spelling:
    "Prem «Comodí del públic» als controls, respon amb el mòbil i mostra el resultat.",
  song: "Posa la cançó, tria qui ha premut el polsador i marca què ha encertat.",
  quote: "Tria què respon el concursant, o pregunta-ho al públic.",
  donut:
    "Clica els controls i fes servir les tecles que hi surten: Espai engega el temps, Enter és un encert i Tab canvia de concursant.",
  scores: "La taula de punts, com surt al final.",
  winner: "El suspens, i el nom quan el mostres.",
  publicWinner:
    "El mateix per al públic. Si ningú no té punts, hi ha dos noms de mostra empatats.",
};

const SCREEN = "/screen?live.trial=on";
const PHONE = "/join?live.trial=on";
const CONTROLS = `/admin?live.trial=on&show=${TRIAL_ID}&tab=live`;

/**
 * Route `/`: every page, and a trial of every game.
 *
 * The three frames are the real pages with `live.trial` on, so they share a
 * database of their own in this browser: no session has to exist, and the real
 * ones never notice.
 */
export function StartApp() {
  const db = useMemo(() => {
    const config = loadConfig();
    config.live.trial = true;
    return createDb(config);
  }, []);
  const [pick, setPick] = useState<Pick>("lobby");
  /** The controls keep their own state: a new number loads them again. */
  const [round, setRound] = useState(0);

  async function start(next: Pick): Promise<void> {
    await place(db, next);
    setPick(next);
    setRound((n) => n + 1);
  }

  useEffect(() => void start("lobby"), []);

  async function clear(): Promise<void> {
    await db.remove(paths.show(TRIAL_ID));
    await db.remove("donut-live");
    dropDraft(TRIAL_ID);
    await start(pick);
  }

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
        <b>Prova:</b>
        {PICKS.map(([id, label]) => (
          <button
            key={id}
            class={`tab ${pick === id ? "selected" : ""}`}
            onClick={() => void start(id)}
          >
            {label}
          </button>
        ))}
        <button class="link" onClick={() => void clear()}>
          Esborra la prova i torna a començar
        </button>
      </div>
      <p class="muted start-how">
        {HOW[pick]} Tot queda en aquest navegador; no toca cap sessió.
      </p>

      {round > 0 && (
        <div class="start-frames">
          <Frame name="screen" title="Pantalla gran" path={SCREEN} />
          <Frame name="phone" title="Mòbil del públic" path={PHONE} />
          <Frame key={round} name="controls" title="Controls" path={CONTROLS} />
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

/** Put the trial at the start of a game, whatever was going on in it. */
async function place(db: Db, pick: Pick): Promise<void> {
  let show = await loadShow(db, TRIAL_ID);
  if (!show) {
    show = sampleShow();
    await saveShow(db, show);
  }
  const step = show.order.findIndex((item) => item.type === pick);
  const control: Control = {
    ...newControl(show),
    ...(pick === "lobby" ||
    pick === "scores" ||
    pick === "winner" ||
    pick === "publicWinner"
      ? { scene: pick, adjust: pick === "lobby" ? {} : SAMPLE_POINTS }
      : // A game can have been deleted from the trial's preparation.
        step >= 0 && { scene: "game", step }),
  };
  await sampleTie(db, pick === "publicWinner");
  await saveControl(db, control);
  await db.set(paths.current(), { showId: TRIAL_ID, openedAt: Date.now() });
}

/** Two made-up people in a tie, only while that step is on and needs them. */
async function sampleTie(db: Db, wanted: boolean): Promise<void> {
  for (const id of Object.keys(SAMPLE_PUBLIC))
    await db.remove(paths.player(TRIAL_ID, id));
  if (!wanted) return;
  const players = await db.get<Record<string, Player>>(paths.players(TRIAL_ID));
  if (publicWinners(players).length) return;
  for (const [id, name] of Object.entries(SAMPLE_PUBLIC))
    await db.set(paths.player(TRIAL_ID, id), {
      name,
      joinedAt: Date.now(),
      points: 5,
    });
}
