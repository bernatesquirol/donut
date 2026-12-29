import type { ComponentChildren } from "preact";
import {
  useEffect,
  useErrorBoundary,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import { renderSVG } from "uqr";
import { loadConfig, type AppConfig } from "../config";
import type { LiveMatch } from "../live/types";
import { deviceLink, link } from "../router";
import { WildcardIcon } from "../ui/WildcardIcon";
import { createBoard } from "../game/board";
import { donutShape, snippet } from "../game/cut";
import { leaderboard, moves, publicWinners } from "../show/ask";
import { useCountdown } from "../show/countdown";
import { createDb, paths, type Db } from "../show/db";
import { useOffline } from "../show/offline";
import { usePhotos, WIFI, type Photos } from "../show/photos";
import { followStage } from "../show/store";
import {
  NO_MARGINS,
  WILDCARDS,
  type Answer,
  type Mark,
  type Player,
  type SceneKind,
  type StagePlayer,
  type Stage,
  type StageAsk,
  type StageGame,
} from "../show/types";
import { deName, pointsLabel } from "../show/words";
import { DonutBoard } from "./DonutBoard";
import { Fit } from "./Fit";
import {
  isPreview,
  PREVIEW_ORIGIN,
  PREVIEW_READY,
  type PreviewScene,
} from "./preview";
import { isVersus, useStage } from "./transition";

/** The most names a tie of the public puts on the screen. */
const MAX_TIED = 12;

/**
 * Route `/screen`: what the room sees, projected behind the stage.
 *
 * Follows whichever session the admin has open, and draws only the `Stage`
 * the admin publishes — which never holds an answer before it is revealed.
 */
export function ScreenApp() {
  const config = useMemo(() => loadConfig(), []);
  const offline = useOffline(config);
  const db = useMemo(() => createDb(config), [offline]);
  return isPreview() ? (
    <PreviewScreen db={db} config={config} />
  ) : (
    <LiveScreen key={String(offline)} db={db} config={config} />
  );
}

interface Source {
  db: Db;
  config: AppConfig;
}

/**
 * What draws the donut is only fetched with the first one: do it now, while
 * there surely is a network. See offline.ts.
 */
let warmed: Promise<void> | null = null;
function ready(config: AppConfig): Promise<void> {
  return (warmed ??= createBoard(document.createElement("div"), config).then(
    (board) => board.destroy(),
    (err) => console.warn("[screen] could not get the donut ready", err),
  ));
}

/** The session that is open. */
function LiveScreen(props: Source) {
  const { db } = props;
  const [stage, setStage] = useStage();
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const photos = usePhotos(db, stage?.showId ?? "");
  useEffect(() => void ready(props.config), []);

  useEffect(() => followStage(db, (s) => setStage(s)), []);

  const code = stage?.code ?? "";
  useEffect(() => {
    seen.current = null;
    setPlayers({});
    setAnswers({});
    setArrivals([]);
    if (!code) return;
    return db.on<Record<string, Player>>(paths.players(code), (v) => {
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
  }, [code]);

  const askId = stage?.ask?.id ?? "";
  useEffect(() => {
    // The last question's answers stay when it leaves the screen: they say who
    // moved in the leaderboard, until there is another question.
    if (!code || !askId) return;
    setAnswers({});
    return db.on<Record<string, Answer>>(paths.answers(code, askId), (v) =>
      setAnswers(v ?? {}),
    );
  }, [code, askId]);

  return (
    <OrLogo again={stage}>
      <ScreenView
        {...props}
        stage={stage}
        photos={photos}
        players={players}
        answers={Object.keys(answers).length}
        moved={moves(players, answers)}
        arrivals={arrivals}
      />
    </OrLogo>
  );
}

/** The logo if what is inside cannot be drawn, until `again` changes. */
function OrLogo(props: { again: unknown; children: ComponentChildren }) {
  const [error, retry] = useErrorBoundary((err) =>
    console.error("[screen] could not draw", err),
  );
  useEffect(() => {
    if (error) retry();
  }, [props.again]);
  return error ? <Logo stage={null} /> : <>{props.children}</>;
}

/** Whatever the admin sends, to see how it looks. */
function PreviewScreen(props: Source) {
  const [scene, setScene] = useState<PreviewScene | null>(null);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (
        e.source === window.parent &&
        (PREVIEW_ORIGIN === "*" || e.origin === PREVIEW_ORIGIN)
      )
        setScene(e.data as PreviewScene);
    };
    window.addEventListener("message", hear);
    window.parent.postMessage(PREVIEW_READY, PREVIEW_ORIGIN);
    return () => window.removeEventListener("message", hear);
  }, []);
  if (!scene) return null;
  return <ScreenView {...props} {...scene} moved={new Map()} arrivals={[]} />;
}

interface Arrival {
  id: string;
  name: string;
}

/**
 * The page. On the right, at the entrance, how to join; and there and while a
 * question is put to the public, their leaderboard. Along the foot: the two contestants, their
 * points and their wildcards.
 */
export function ScreenView(
  props: Source & {
    stage: Stage | null;
    photos: Photos;
    players: Record<string, Player>;
    /** How many have come in for the question. */
    answers: number;
    moved: Map<string, 1 | -1>;
    arrivals: Arrival[];
    donut?: LiveMatch | null;
  },
) {
  const { db, config, stage, players, photos } = props;
  const code = stage?.code ?? "";
  // The trial's phones need no code, and a real one scans its way to the
  // session that is open.
  const joinUrl = deviceLink(
    code && !config.live.trial ? `/join?codi=${code}` : "/join",
  );
  const qr = useMemo(
    () =>
      renderSVG(joinUrl, {
        border: 1,
        whiteColor: "#ffffff",
        blackColor: "#0b0d11",
      }),
    [joinUrl],
  );
  // The code is said apart: without it, the address is short enough to type.
  const address = joinUrl.replace(/^https?:\/\//, "").replace(/\?.*$/, "");

  // The donut is the board: with the light screen too.
  const donut = stage?.scene === "game" && stage.game?.kind === "donut";

  if (stage && isVersus(stage)) return <Versus stage={stage} photos={photos} />;
  if (stage?.light && !stage.ask && !donut) {
    return (
      <LightScreen
        stage={stage}
        qr={qr}
        wifi={photos[WIFI]}
        address={address}
      />
    );
  }

  // With nothing to draw it is the logo too. Only the donut starts from black.
  const nothing = stage?.scene === "game" && !stage.game && !stage.ask;
  if (!stage || stage.scene === "logo" || nothing)
    return <Logo stage={stage} />;

  const count = Object.keys(players).length;
  const lobby = stage.scene === "lobby";
  const final = stage.scene === "winner" || stage.scene === "publicWinner";
  const answering = stage.game?.seat ?? -1;
  // At the entrance, as soon as there is a session to join.
  const side = !!code && (lobby || (!!stage.ask && !final));

  return (
    <Page scene={stage.scene} stage={stage}>
      <div class={`bs ${side ? "with-side" : ""}`}>
        <main class="bs-main">
          {lobby && <Start />}
          {stage.scene === "game" && stage.game && (donut || !stage.light) && (
            <GameView
              config={config}
              game={stage.game}
              stage={stage}
              donut={props.donut}
            />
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
          {stage.scene === "winner" && <Winner stage={stage} photos={photos} />}
          {stage.scene === "publicWinner" && (
            <PublicWinner stage={stage} players={players} />
          )}
          {stage.ask && !lobby && (
            <AskView
              db={db}
              ask={stage.ask}
              answers={props.answers}
              stage={stage}
            />
          )}
        </main>

        {side && (
          <aside class="bs-side">
            {lobby && (
              <>
                <Ways qr={qr} wifi={photos[WIFI]} />
                <Code code={code} />
                <div class="bs-url">{address}</div>
              </>
            )}
            <div class="bs-count">{count} jugant</div>
            <ol class="bs-board">
              {leaderboard(players, 8).map((p) => (
                <li key={p.id}>
                  <span>{p.name}</span>
                  <Move way={props.moved.get(p.id)} />
                  <b>{p.points}</b>
                </li>
              ))}
            </ol>
            <div class="bs-arrivals">
              {props.arrivals.map((a) => (
                <div class="bs-arrival" key={a.id}>
                  + {a.name}
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* The donut names both contestants itself, and needs the height. */}
        {!lobby && !final && !donut && (
          <footer class="bs-players">
            {seatsOf(stage).map(({ p, i }) => (
              <div class={`bs-player ${answering === i ? "on" : ""}`} key={i}>
                <Photo src={photos[i]} />
                <div class="bs-pname">
                  <div class="bs-name">{p.name}</div>
                  <Wildcards player={p} />
                </div>
              </div>
            ))}
          </footer>
        )}
      </div>
    </Page>
  );
}

/** What to scan to come in: the session and, if there is one, the Wi-Fi first. */
function Ways(props: { qr: string; wifi: string }) {
  const { qr, wifi } = props;
  return (
    <div class={`bs-ways ${wifi ? "two-ways" : ""}`}>
      {wifi && (
        <div class="bs-way">
          <div class="bs-scan">1. Connecteu-vos al wifi</div>
          <div class="bs-qr">
            <img src={wifi} alt="" />
          </div>
        </div>
      )}
      <div class="bs-way">
        <div class="bs-scan">{wifi ? "2. " : ""}Escanegeu el QR</div>
        <div class="bs-qr" dangerouslySetInnerHTML={{ __html: qr }} />
      </div>
    </div>
  );
}

/** The light big screen at the entrance, with the QR, and at the end. */
function LightScreen(props: {
  stage: Stage;
  qr: string;
  wifi: string;
  address: string;
}) {
  const { stage } = props;
  const qr = stage.scene === "lobby" && !!stage.code;
  return (
    // The entrance's page: black, because the logo is white, and a big QR.
    <Page scene="lobby" stage={stage}>
      <div class={`bs ${qr ? "with-side" : ""}`}>
        <main class="bs-main">
          <Start />
        </main>
        {qr && (
          <aside class="bs-side">
            <Ways qr={props.qr} wifi={props.wifi} />
            <Code code={stage.code} />
            <div class="bs-url">{props.address}</div>
          </aside>
        )}
      </div>
    </Page>
  );
}

/** The light screen while they play: the logo's page, and who is playing. */
function Versus(props: { stage: Stage; photos: Photos }) {
  const { stage, photos } = props;
  return (
    // Black, like the entrance: the logo is white.
    <Page scene="lobby" stage={stage}>
      <div class="bs bs-versus">
        <main class="bs-main">
          <Start />
        </main>
        <footer class="bs-rivals">
          {seatsOf(stage).map(({ p, i }) => (
            <div class="bs-rival" key={i}>
              {photos[i] ? (
                <Photo src={photos[i]} />
              ) : (
                <div class="bs-photo bs-initial">
                  {[...p.name.trim()][0] ?? "?"}
                </div>
              )}
              <div class="bs-pname bs-name">{p.name}</div>
            </div>
          ))}
        </footer>
      </div>
    </Page>
  );
}

/** The whole projector, and inside it the part the admin says can be seen. */
function Page(props: {
  scene: SceneKind;
  stage: Stage | null;
  children: ComponentChildren;
}) {
  const fit = { ...NO_MARGINS, ...props.stage?.fit };
  return (
    <div
      class={`bs-page scene-${props.scene}`}
      style={{
        // Padding in per cent is always of the width.
        padding: `${fit.top}vh ${fit.right}vw ${fit.bottom}vh ${fit.left}vw`,
        "--size": fit.text,
      }}
    >
      <div class="bs-safe">
        {props.children}
        {props.stage?.guide && <div class="bs-guide" />}
      </div>
    </div>
  );
}

function Photo(props: { src: string }) {
  return props.src ? <img class="bs-photo" src={props.src} alt="" /> : null;
}

function Wildcards(props: { player: StagePlayer }) {
  const { wildcardsUsed } = props.player;
  return (
    <div class="bs-wild">
      {Array.from({ length: WILDCARDS }, (_, n) => (
        <WildcardIcon key={n} spent={n < wildcardsUsed} />
      ))}
    </div>
  );
}

function Code(props: { code: string }) {
  if (!props.code) return null;
  return (
    <div class="bs-code">
      <small>Codi</small>
      {props.code}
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

/** The station's logo and the show's name: before, between and at the entrance. */
function Logo(props: { stage: Stage | null }) {
  return (
    <Page scene="logo" stage={props.stage}>
      <Start />
    </Page>
  );
}

/** The show's name, a donut with the letters cut out: white, for black. */
const NAME_IMAGE = link("/assets/el-donut.png");

function Start() {
  return (
    <div class="bs-start">
      <img src={link("/assets/radio-mandra.png")} alt="Ràdio Mandra" />
      <img class="bs-start-name" src={NAME_IMAGE} alt="El Donut" />
    </div>
  );
}

function GameView(props: {
  config: AppConfig;
  game: StageGame;
  stage: Stage;
  donut?: LiveMatch | null;
}) {
  const { game, stage } = props;
  if (game.kind === "donut") {
    return (
      <div class="bs-game donut">
        <DonutBoard
          config={props.config}
          room={game.room}
          still={props.donut}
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
              {reveal.who?.map((line) => (
                <div class="bs-who" key={line}>
                  ✓ {line}
                </div>
              ))}
            </div>
          ) : (
            <>
              <div class="bs-eq">
                {/* One slow wave from left to right, taller in the middle. */}
                {Array.from({ length: 16 }, (_, i) => (
                  <span
                    key={i}
                    style={{
                      height: `${35 + 65 * Math.sin(((i + 0.5) / 16) * Math.PI)}%`,
                      animationDelay: `${i * 0.2 - 3.2}s`,
                    }}
                  />
                ))}
              </div>
              <div class="bs-def small">Qui la sap?</div>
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
  const who = ask.seat >= 0 ? props.stage.players[ask.seat]?.name : "";
  return (
    <div class="bs-ask">
      <Fit class="bs-ask-inner">
        <div class="bs-kicker">
          👥 PREGUNTA AL PÚBLIC
          {/* The donut asks the room without spending a wildcard. */}
          {who &&
            (ask.kind === "word"
              ? ` · ${who.toUpperCase()}`
              : ` · COMODÍ ${deName(who).toUpperCase()}`)}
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

function Winner(props: { stage: Stage; photos: Photos }) {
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
        {!draw && <Photo src={props.photos[stage.winner]} />}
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
