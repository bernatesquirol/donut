import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { renderSVG } from "uqr";
import { loadConfig } from "../config";
import { deviceLink } from "../router";
import { donutShape, snippet } from "../game/cut";
import { leaderboard, moves, publicWinners } from "../show/ask";
import { useCountdown } from "../show/countdown";
import { createDb, paths, type Db } from "../show/db";
import { followStage } from "../show/store";
import {
  WILDCARDS,
  type Answer,
  type Mark,
  type Player,
  type StagePlayer,
  type Stage,
  type StageAsk,
  type StageGame,
} from "../show/types";
import { deName, pointsLabel } from "../show/words";
import { DonutBoard } from "./DonutBoard";
import { Fit } from "./Fit";

/** The most names a tie of the public puts on the screen. */
const MAX_TIED = 12;

/**
 * Route `/screen`: what the room sees, projected behind the stage.
 *
 * Follows whichever session the admin has open, and draws only the `Stage`
 * the admin publishes — which never holds an answer before it is revealed.
 * Always on the right: how to join, who is playing along, and the public's
 * leaderboard. Always along the foot: the two contestants, their points and
 * their wildcards.
 */
export function ScreenApp() {
  const config = useMemo(() => loadConfig(), []);
  const db = useMemo(() => createDb(config), []);
  const [stage, setStage] = useState<Stage | null>(null);
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [arrivals, setArrivals] = useState<{ id: string; name: string }[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const joinUrl = deviceLink("/join");
  const qr = useMemo(
    () =>
      renderSVG(joinUrl, {
        border: 1,
        whiteColor: "#ffffff",
        blackColor: "#0b0d11",
      }),
    [joinUrl],
  );

  useEffect(() => followStage(db, (s) => setStage(s)), []);

  const showId = stage?.showId ?? "";
  useEffect(() => {
    seen.current = null;
    setPlayers({});
    setAnswers({});
    if (!showId) return;
    return db.on<Record<string, Player>>(paths.players(showId), (v) => {
      const all = v ?? {};
      setPlayers(all);
      // The first read is everyone already here; only later ones are arrivals.
      if (!seen.current) {
        seen.current = new Set(Object.keys(all));
        return;
      }
      const fresh = Object.entries(all).filter(
        ([id]) => !seen.current!.has(id),
      );
      for (const [id] of fresh) seen.current.add(id);
      if (fresh.length) {
        setArrivals((list) =>
          [...fresh.map(([id, p]) => ({ id, name: p.name })), ...list].slice(
            0,
            6,
          ),
        );
        for (const [id] of fresh) {
          setTimeout(
            () => setArrivals((list) => list.filter((a) => a.id !== id)),
            7000,
          );
        }
      }
    });
  }, [showId]);

  const askId = stage?.ask?.id ?? "";
  useEffect(() => {
    // The last question's answers stay when it leaves the screen: they say who
    // moved in the leaderboard, until there is another question.
    if (!showId || !askId) return;
    setAnswers({});
    return db.on<Record<string, Answer>>(paths.answers(showId, askId), (v) =>
      setAnswers(v ?? {}),
    );
  }, [showId, askId]);

  if (!stage) {
    return (
      <div class="bs bs-empty">
        <div class="bs-logo">EL DONUT</div>
        <div class="bs-sub">Esperant que s'obri la sessió…</div>
      </div>
    );
  }

  const count = Object.keys(players).length;
  const moved = moves(players, answers);
  const lobby = stage.scene === "lobby";
  const final = stage.scene === "winner" || stage.scene === "publicWinner";
  const answering = stage.game?.seat ?? -1;

  return (
    <div class={`bs scene-${stage.scene}`}>
      <main class="bs-main">
        {lobby && (
          <Lobby stage={stage} qr={qr} url={joinUrl} players={players} />
        )}
        {stage.scene === "game" && stage.game && (
          <GameView db={db} config={config} game={stage.game} stage={stage} />
        )}
        {stage.scene === "break" && (
          <>
            <Backdrop name={stage.breakLabel} />
            <Fit class="bs-center">
              <div class="bs-kicker">PUBLICITAT</div>
              <div class="fit-word bs-huge">{stage.breakLabel}</div>
            </Fit>
          </>
        )}
        {stage.scene === "scores" && <Scores stage={stage} />}
        {stage.scene === "winner" && <Winner stage={stage} />}
        {stage.scene === "publicWinner" && (
          <PublicWinner stage={stage} players={players} />
        )}
        {stage.ask && stage.scene !== "lobby" && (
          <AskView
            db={db}
            ask={stage.ask}
            answers={Object.keys(answers).length}
            stage={stage}
          />
        )}
      </main>

      {!lobby && !final && (
        <aside class="bs-side">
          <div class="bs-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          <div class="bs-url">{joinUrl.replace(/^https?:\/\//, "")}</div>
          <div class="bs-count">{count} jugant</div>
          <ol class="bs-board">
            {leaderboard(players, 8).map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <Move way={moved.get(p.id)} />
                <b>{p.points}</b>
              </li>
            ))}
          </ol>
          <div class="bs-arrivals">
            {arrivals.map((a) => (
              <div class="bs-arrival" key={a.id}>
                + {a.name}
              </div>
            ))}
          </div>
        </aside>
      )}

      {!lobby && !final && (
        <footer class="bs-players">
          {seatsOf(stage).map(({ p, i }) => (
            <div class={`bs-player ${answering === i ? "on" : ""}`} key={i}>
              <div class="bs-pname">
                <div class="bs-name">{p.name}</div>
                <div class="bs-wild">
                  {Array.from({ length: WILDCARDS }, (_, n) => (
                    <i key={n} class={n < p.wildcardsUsed ? "spent" : ""} />
                  ))}
                </div>
              </div>
              <div class="bs-ptotal">{p.total}</div>
            </div>
          ))}
        </footer>
      )}
    </div>
  );
}

/** Up or down in the leaderboard. Empty, it keeps the names lined up. */
function Move(props: { way?: 1 | -1 }) {
  const { way } = props;
  return (
    <i class={way ? (way > 0 ? "up" : "down") : ""}>
      {way ? (way > 0 ? "▲" : "▼") : ""}
    </i>
  );
}

/** The contestants from left to right, each with their seat. */
function seatsOf(stage: Stage): { p: StagePlayer; i: number }[] {
  const seats = stage.players.map((p, i) => ({ p, i }));
  return stage.swapSides ? seats.reverse() : seats;
}

/** The poster's big donut, behind the words. */
function Backdrop(props: { name: string }) {
  const path = useMemo(() => {
    const { outer, hole } = donutShape(props.name);
    return [outer, hole].map((p) => `M${p.join("L")}Z`).join("");
  }, [props.name]);
  return (
    <svg class="bs-backdrop" viewBox="-1 -1 2 2" aria-hidden="true">
      <path d={path} fill-rule="evenodd" />
    </svg>
  );
}

function Lobby(props: {
  stage: Stage;
  qr: string;
  url: string;
  players: Record<string, Player>;
}) {
  const names = Object.entries(props.players).sort(
    (a, b) => (a[1].joinedAt ?? 0) - (b[1].joinedAt ?? 0),
  );
  const newest = new Set(names.slice(-3).map(([id]) => id));
  return (
    <div class="bs-lobby">
      <Backdrop name={props.stage.title} />
      <Fit class="bs-lobby-left">
        <div class="fit-word bs-logo">{props.stage.title || "EL DONUT"}</div>
        <div class="bs-vs">
          <span>{seatsOf(props.stage)[0]?.p.name}</span>
          <i>vs</i>
          <span>{seatsOf(props.stage)[1]?.p.name}</span>
        </div>
        <div class="bs-cloud">
          {names.map(([id, p]) => (
            <span key={id} class={newest.has(id) ? "new" : ""}>
              {p.name}
            </span>
          ))}
        </div>
      </Fit>
      <div class="bs-lobby-right">
        <div class="bs-qr big" dangerouslySetInnerHTML={{ __html: props.qr }} />
        <div class="bs-url big">{props.url.replace(/^https?:\/\//, "")}</div>
        <div class="bs-count big">{names.length} persones connectades</div>
      </div>
    </div>
  );
}

function GameView(props: {
  db: Db;
  config: ReturnType<typeof loadConfig>;
  game: StageGame;
  stage: Stage;
}) {
  const { game, stage } = props;
  if (game.kind === "donut") {
    return (
      <div class="bs-game donut">
        <DonutBoard
          config={props.config}
          room={game.room}
          title={game.title}
          swapped={!!stage.swapSides}
        />
      </div>
    );
  }

  const who = game.seat >= 0 ? stage.players[game.seat]?.name : "";
  const reveal = game.reveal;

  return (
    <div class="bs-game">
      <div class="bs-head">
        <span class="bs-title">{game.title}</span>
        <span class="bs-heading">{game.heading}</span>
        {game.turn && !game.reveal && (
          <TurnView db={props.db} turn={game.turn} />
        )}
      </div>

      {game.kind === "spelling" && (
        <Fit class="bs-card">
          {who && <div class="bs-who">{who}</div>}
          {reveal ? (
            <div class={`fit-word bs-word ${reveal.result}`}>
              {reveal.answer.toUpperCase()}
              <span class="bs-mark">
                {reveal.result === "correct"
                  ? "✓"
                  : reveal.result === "wrong"
                    ? "✗"
                    : ""}
              </span>
            </div>
          ) : null}
          <div class={`bs-def ${reveal ? "small" : ""}`}>{game.text}</div>
          <Marks game={game} stage={stage} />
        </Fit>
      )}

      {game.kind === "song" && (
        <Fit class="bs-card">
          {reveal ? (
            <div class="bs-song">
              <div class={`fit-word bs-word ${reveal.result}`}>
                {reveal.answer}
              </div>
              <div class="bs-detail">{reveal.detail}</div>
              {reveal.blurb && <div class="bs-blurb">{reveal.blurb}</div>}
              {reveal.chosen >= 0 && reveal.result === "correct" && (
                <div class="bs-who">✓ {stage.players[reveal.chosen]?.name}</div>
              )}
            </div>
          ) : (
            <>
              <div class={`bs-eq ${game.playing ? "on" : ""}`}>
                {Array.from({ length: 16 }, (_, i) => (
                  <span
                    key={i}
                    style={{ animationDelay: `${(i * 137) % 600}ms` }}
                  />
                ))}
              </div>
              {game.buzzed >= 0 ? (
                <div class="fit-word bs-buzz">
                  🔔 {stage.players[game.buzzed]?.name}
                </div>
              ) : (
                <div class="bs-def small">
                  {game.playing ? "Escolteu…" : "Qui la sap?"}
                </div>
              )}
            </>
          )}
        </Fit>
      )}

      {game.kind === "quote" && (
        <Fit class="bs-card">
          {who && <div class="bs-who">{who}</div>}
          <div class="bs-quote">“{game.text}”</div>
          <div class={`bs-options ${reveal ? "shown" : ""}`}>
            {game.options.map((o, i) => {
              const cls = reveal
                ? `${reveal.correct === i ? "right" : ""} ${reveal.chosen === i ? "chosen" : ""}`
                : "";
              return (
                <div class={`bs-option ${cls}`} key={i}>
                  <b>{i === 0 ? "A" : "B"}</b> {o}
                </div>
              );
            })}
          </div>
          <Marks game={game} stage={stage} />
        </Fit>
      )}
    </div>
  );
}

/** The contestant's clock: running, stopped, or out of time. */
function TurnView(props: { db: Db; turn: NonNullable<StageGame["turn"]> }) {
  const { endsAt, left } = props.turn;
  const running = useCountdown(props.db, endsAt);
  const s = endsAt ? running : Math.ceil(left / 1000);
  if (s === null) return null;
  return (
    <span
      class={`bs-turn ${s <= 5 ? "last" : ""} ${!endsAt && s ? "paused" : ""}`}
    >
      {s || "Temps!"}
    </span>
  );
}

/** What is cut out of the paper once a question is resolved. */
const CUTS = {
  correct: "M-.56 .04L-.33 -.2L-.13 .08L.4 -.5L.6 -.27L-.1 .52Z",
  wrong:
    "M-.5 -.29L-.27 -.52L.02 -.2L.33 -.5L.51 -.28L.22 .02L.52 .3L.28 .52L-.01 .23L-.31 .5L-.52 .27L-.22 -.01Z",
};
const MARK_LABEL: Record<Mark, string> = {
  open: "pendent",
  correct: "encertada",
  wrong: "fallada",
};

/** A question of a contestant: a scrap of paper with its number, then ✓ or ✗. */
function PaperMark(props: { mark: Mark; n: number; cutFor: string }) {
  const { mark, n, cutFor } = props;
  const paper = useMemo(() => `M${snippet(cutFor).join("L")}Z`, [cutFor]);
  return (
    <svg
      class={`bs-paper ${mark}`}
      viewBox="-1 -1 2 2"
      role="img"
      aria-label={`Pregunta ${n}: ${MARK_LABEL[mark]}`}
    >
      <path d={paper} />
      {mark === "open" ? (
        <text y="0.36" text-anchor="middle">
          {n}
        </text>
      ) : (
        <path class="cut" d={CUTS[mark]} />
      )}
    </svg>
  );
}

function Marks(props: { game: StageGame; stage: Stage }) {
  return (
    <div class="bs-marks">
      {seatsOf(props.stage).map(({ p, i: seat }) => (
        <div key={seat} class="bs-markrow">
          <span>{p.name}</span>
          {props.game.marks[seat].map((m, i) => (
            <PaperMark key={i} mark={m} n={i + 1} cutFor={`${p.name} ${i}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

function AskView(props: {
  db: Db;
  ask: StageAsk;
  answers: number;
  stage: Stage;
}) {
  const { ask } = props;
  const left = useCountdown(props.db, ask.phase === "open" ? ask.endsAt : 0);
  const open = ask.phase === "open" && left !== 0;
  const r = ask.result;
  // Before the reveal, the same counts with nothing marked as right.
  const v = r ?? ask.votes;
  const turn = props.stage.game?.turn;
  const who = ask.seat >= 0 ? props.stage.players[ask.seat]?.name : "";
  return (
    <div class="bs-ask">
      <Fit class="bs-ask-inner">
        <div class="bs-kicker">
          👥 PREGUNTA AL PÚBLIC
          {who ? ` · COMODÍ ${deName(who).toUpperCase()}` : ""}
        </div>
        <div class="bs-heading">{ask.heading}</div>
        {ask.kind !== "song" && (
          <div class="bs-ask-prompt">
            {ask.kind === "quote" ? `“${ask.prompt}”` : ask.prompt}
          </div>
        )}
        {ask.kind === "song" && !r && (
          <div class="bs-ask-prompt">Quina cançó és? Títol i artista.</div>
        )}

        {open && left !== null && (
          <div class={`bs-clock ${left <= 5 ? "last" : ""}`}>{left}</div>
        )}
        {open && (
          <div class="bs-ask-live">
            <span class="pulse">●</span> Responeu des del mòbil ·{" "}
            <b>{props.answers}</b> respostes
          </div>
        )}
        {!open && !v && (
          <div class="bs-ask-live">Temps! {props.answers} respostes</div>
        )}

        {v && ask.kind === "quote" && (
          <div class="bs-bars">
            {ask.options.map((o, i) => {
              const n = v.tally[i] ?? 0;
              const pct = v.total ? Math.round((n * 100) / v.total) : 0;
              return (
                <div
                  class={`bs-bar ${r && o === r.answer ? "right" : ""}`}
                  key={i}
                >
                  <span class="label">{o}</span>
                  <span class="fill" style={{ width: `${pct}%` }} />
                  <span class="pct">
                    {n} · {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {!r && v && ask.kind !== "quote" && (
          <ul class="bs-top votes">
            {v.top.map((t, i) => (
              <li key={i}>
                {t.text || "—"} <b>{t.count}</b>
              </li>
            ))}
          </ul>
        )}
        {!r && v && (
          <div class="bs-ask-live">
            {v.total === 1 ? "1 resposta" : `${v.total} respostes`}
          </div>
        )}
        {!r && v && turn && <TurnView db={props.db} turn={turn} />}
        {r && ask.kind !== "quote" && (
          <div class="bs-ask-result">
            <div class="fit-word bs-word correct">{r.answer}</div>
            {r.detail && <div class="bs-detail">{r.detail}</div>}
            <div class="bs-ask-live">
              {r.correct} de {r.total} l'han encertada
              {r.total ? ` · ${Math.round((r.correct * 100) / r.total)}%` : ""}
            </div>
            <ul class="bs-top">
              {r.top.map((t, i) => (
                <li key={i} class={t.correct ? "right" : ""}>
                  {t.text || "—"} <b>{t.count}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Fit>
    </div>
  );
}

function Scores(props: { stage: Stage }) {
  const { stage } = props;
  return (
    <Fit class="bs-center">
      <div class="bs-kicker">RECOMPTE FINAL</div>
      <table class="bs-table">
        <thead>
          <tr>
            <th />
            {seatsOf(stage).map(({ p, i }) => (
              <th key={i}>{p.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stage.table.map((row, i) => (
            <tr key={i}>
              <td>{row.title}</td>
              {seatsOf(stage).map(({ i }) => (
                <td key={i}>{row.points[i]}</td>
              ))}
            </tr>
          ))}
          <tr class="total">
            <td>TOTAL</td>
            {seatsOf(stage).map(({ p, i }) => (
              <td key={i}>{p.total}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </Fit>
  );
}

function Winner(props: { stage: Stage }) {
  const { stage } = props;
  if (!stage.winnerRevealed) {
    return (
      <Fit class="bs-center">
        <div class="fit-word bs-huge suspense">I el guanyador és…</div>
      </Fit>
    );
  }
  const draw = stage.winner === 2;
  const p = stage.players[stage.winner];
  return (
    <>
      <Confetti />
      <Fit class="bs-center">
        <div class="bs-kicker">{draw ? "" : "🏆 GUANYADOR"}</div>
        <div class="fit-word bs-huge win">{draw ? "EMPAT!" : p?.name}</div>
        <div class="bs-sub">
          {stage.players[0]?.name} {stage.players[0]?.total} ·{" "}
          {stage.players[1]?.name} {stage.players[1]?.total}
        </div>
      </Fit>
    </>
  );
}

/** The same card for the public, where any number of people can tie. */
function PublicWinner(props: {
  stage: Stage;
  players: Record<string, Player>;
}) {
  if (!props.stage.publicWinnerRevealed) {
    return (
      <Fit class="bs-center">
        <div class="fit-word bs-huge suspense">
          I el guanyador del públic és…
        </div>
      </Fit>
    );
  }
  const who = publicWinners(props.players);
  if (!who.length) {
    return (
      <Fit class="bs-center">
        <div class="bs-kicker">EL PÚBLIC</div>
        <div class="fit-word bs-huge">Ningú no ha puntuat</div>
      </Fit>
    );
  }
  // Names nobody could read from their seat are worth less than a count.
  const shown = who.length > MAX_TIED ? who.slice(0, MAX_TIED - 1) : who;
  const more = who.length - shown.length;
  return (
    <>
      <Confetti />
      <Fit class="bs-center">
        <div class="bs-kicker">
          {who.length > 1 ? "🏆 EMPAT DEL PÚBLIC" : "🏆 GUANYADOR DEL PÚBLIC"}
        </div>
        {who.length === 1 ? (
          <div class="fit-word bs-huge win">{who[0].name}</div>
        ) : (
          <div class={`bs-tied ${who.length > 4 ? "many" : ""}`}>
            {shown.map((p) => (
              <span key={p.id}>{p.name}</span>
            ))}
            {more > 0 && <span class="more">i {more} més</span>}
          </div>
        )}
        <div class="bs-sub">{pointsLabel(who[0].points)}</div>
      </Fit>
    </>
  );
}

function Confetti() {
  return (
    <div class="confetti">
      {Array.from({ length: 80 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            animationDelay: `${(i * 113) % 3000}ms`,
            background: [
              "var(--lilac)",
              "var(--red)",
              "var(--text)",
              "var(--lilac)",
              "var(--text)",
            ][i % 5],
          }}
        />
      ))}
    </div>
  );
}
