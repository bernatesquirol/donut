import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { renderSVG } from "uqr";
import { loadConfig } from "../config";
import { deviceLink } from "../router";
import { leaderboard } from "../show/ask";
import { useCountdown } from "../show/countdown";
import { createDb, paths, type Db } from "../show/db";
import { followStage } from "../show/store";
import {
  WILDCARDS,
  type Answer,
  type Player,
  type Stage,
  type StageAsk,
  type StageGame,
} from "../show/types";
import { DonutBoard } from "./DonutBoard";
import { Fit } from "./Fit";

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
  const [answers, setAnswers] = useState(0);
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
    setAnswers(0);
    if (!showId || !askId) return;
    return db.on<Record<string, Answer>>(paths.answers(showId, askId), (v) =>
      setAnswers(Object.keys(v ?? {}).length),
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
  const lobby = stage.scene === "lobby";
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
          <Fit class="bs-center">
            <div class="bs-kicker">PUBLICITAT</div>
            <div class="fit-word bs-huge">{stage.breakLabel}</div>
          </Fit>
        )}
        {stage.scene === "scores" && <Scores stage={stage} />}
        {stage.scene === "winner" && <Winner stage={stage} />}
        {stage.ask && stage.scene !== "lobby" && (
          <AskView db={db} ask={stage.ask} answers={answers} stage={stage} />
        )}
      </main>

      {!lobby && stage.scene !== "winner" && (
        <aside class="bs-side">
          <div class="bs-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          <div class="bs-url">{joinUrl.replace(/^https?:\/\//, "")}</div>
          <div class="bs-count">{count} jugant</div>
          <ol class="bs-board">
            {leaderboard(players, 8).map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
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

      {!lobby && stage.scene !== "winner" && (
        <footer class="bs-players">
          {stage.players.map((p, i) => (
            <div
              class={`bs-player ${answering === i ? "on" : ""} side-${i}`}
              key={i}
            >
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
      <Fit class="bs-lobby-left">
        <div class="fit-word bs-logo">{props.stage.title || "EL DONUT"}</div>
        <div class="bs-vs">
          <span>{props.stage.players[0]?.name}</span>
          <i>vs</i>
          <span>{props.stage.players[1]?.name}</span>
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
        <DonutBoard config={props.config} room={game.room} title={game.title} />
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
          <div class="bs-options">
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
          {reveal?.detail && <div class="bs-detail">{reveal.detail}</div>}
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

function Marks(props: { game: StageGame; stage: Stage }) {
  return (
    <div class="bs-marks">
      {props.game.marks.map((marks, s) => (
        <div key={s} class="bs-markrow">
          <span>{props.stage.players[s]?.name}</span>
          {marks.map((m, i) => (
            <i key={i} class={m}>
              {m === "correct" ? "✓" : m === "wrong" ? "✗" : ""}
            </i>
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
  // Whoever is to answer now: after a song's rebound, not the one who asked.
  const seat = props.stage.game?.seat ?? -1;
  const next = props.stage.players[seat >= 0 ? seat : ask.seat]?.name;
  const who = ask.seat >= 0 ? props.stage.players[ask.seat]?.name : "";
  return (
    <div class="bs-ask">
      <Fit class="bs-ask-inner">
        <div class="bs-kicker">
          👥 PREGUNTA AL PÚBLIC{who ? ` · COMODÍ DE ${who.toUpperCase()}` : ""}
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
            {next && ` · Què respon ${next}?`}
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
            <th>{stage.players[0]?.name}</th>
            <th>{stage.players[1]?.name}</th>
          </tr>
        </thead>
        <tbody>
          {stage.table.map((row, i) => (
            <tr key={i}>
              <td>{row.title}</td>
              <td>{row.points[0]}</td>
              <td>{row.points[1]}</td>
            </tr>
          ))}
          <tr class="total">
            <td>TOTAL</td>
            <td>{stage.players[0]?.total}</td>
            <td>{stage.players[1]?.total}</td>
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
        <div class="bs-kicker">EL JURAT HA DELIBERAT</div>
        <div class="fit-word bs-huge suspense">I el guanyador és…</div>
      </Fit>
    );
  }
  const draw = stage.winner === 2;
  const p = stage.players[stage.winner];
  return (
    <>
      <div class="confetti">
        {Array.from({ length: 80 }, (_, i) => (
          <i
            key={i}
            style={{
              left: `${(i * 37) % 100}%`,
              animationDelay: `${(i * 113) % 3000}ms`,
              background: [
                "#2fbfa8",
                "#ff5c8a",
                "#e8c547",
                "#6aa8ff",
                "var(--text)",
              ][i % 5],
            }}
          />
        ))}
      </div>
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
