import { useEffect, useRef, useState } from "preact/hooks";
import {
  groupAnswers,
  leaderboard,
  publicWinners,
  resultOf,
  scoringWrites,
  votesOf,
} from "../show/ask";
import { useCountdown } from "../show/countdown";
import { WARN_AT } from "../show/cues";
import { paths, type Db } from "../show/db";
import { gamePoints, stageOf, totals } from "../show/stage";
import { listNames, pointsLabel } from "../show/words";
import { loadControl, publishStage, saveControl } from "../show/store";
import { newRuling, turnKey, turnOf, turnSecondsOf } from "../show/turn";
import {
  ASK_SECONDS,
  GAME_LABEL,
  isGame,
  newControl,
  progressOf,
  WILDCARDS,
  type Answer,
  type Control,
  type GameItem,
  type GameProgress,
  type Player,
  type SceneKind,
  type Show,
  type TurnClock,
} from "../show/types";
import {
  DonutControl,
  DonutKeys,
  QuoteControl,
  SongControl,
  SpellingControl,
  useKeys,
  type AskSpec,
} from "./Controllers";
import { useCues } from "./CueSounds";
import { ReadOut } from "./TextBlocks";

/**
 * The show, running. Left: where we are. Middle: the game on stage. Right:
 * the contestants' scores and wildcards, and the public.
 *
 * Every action goes through `update`, which saves the control (so a reloaded
 * tab carries on) and publishes the stage the big screen and the phones read.
 */
export function Live(props: {
  db: Db;
  show: Show;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const { db, show } = props;
  const [control, setControl] = useState<Control | null>(null);
  const ref = useRef<Control | null>(null);
  const rev = useRef(0);
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  // The latest of each, for scoring: two quick clicks must not both count
  // from the same points.
  const latest = useRef({ players, answers });
  const [scoreFailed, setScoreFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadControl(db, show.id).then((c) => {
      if (cancelled) return;
      const next = c ?? newControl(show);
      ref.current = next;
      setControl(next);
      void publishStage(db, stageOf(show, next, ++rev.current));
    });
    return () => {
      cancelled = true;
    };
  }, [show.id]);

  // An edited show (renamed contestant, fixed answer) goes straight to the stage.
  useEffect(() => {
    if (ref.current)
      void publishStage(db, stageOf(show, ref.current, ++rev.current));
  }, [show]);

  useEffect(
    () =>
      db.on<Record<string, Player>>(paths.players(show.id), (v) => {
        latest.current.players = v ?? {};
        setPlayers(v ?? {});
      }),
    [show.id],
  );

  const askId = control?.ask?.id ?? "";
  useEffect(() => {
    latest.current.answers = {};
    setAnswers({});
    setScoreFailed(false);
    if (!askId) return;
    return db.on<Record<string, Answer>>(paths.answers(show.id, askId), (v) => {
      latest.current.answers = v ?? {};
      setAnswers(v ?? {});
    });
  }, [show.id, askId]);

  const offset = useRef(0);
  useEffect(() => {
    void db.serverOffset().then((ms) => (offset.current = ms));
  }, [db]);
  const deadline = (seconds: number): number =>
    seconds > 0 ? Date.now() + offset.current + seconds * 1000 : 0;

  // Time is up: the answers close by themselves.
  const ask = control?.ask;
  const left = useCountdown(db, ask?.phase === "open" ? (ask.endsAt ?? 0) : 0);
  useAlarm(left, () => setPhase("closed"));

  // The contestant's clock. Time up only says so: the admin still rules.
  const { player: cues, view: cueVideos } = useCues(show, !!control);
  const onTable = control?.scene === "game" ? show.order[control.step] : null;
  const turn =
    control && isGame(onTable ?? undefined)
      ? turnOf(onTable as GameItem, control)
      : null;
  const turnLeft = useCountdown(db, turn?.endsAt ?? 0);
  useAlarm(turnLeft, () =>
    update((c) =>
      c.turn ? { ...c, turn: { ...c.turn, endsAt: 0, left: 0 } } : c,
    ),
  );

  /** Sound the warning and the end of a clock, and do what its end does. */
  function useAlarm(seconds: number | null, onEnd: () => void): void {
    const before = useRef<number | null>(null);
    useEffect(() => {
      const was = before.current;
      before.current = seconds;
      if (seconds === null) return;
      if (seconds === 0) {
        // Already over when the page loaded: nothing to announce.
        if (was) cues.play("timeup");
        onEnd();
      } else if (was !== null && was > WARN_AT && seconds <= WARN_AT) {
        cues.play("warning");
      }
    }, [seconds]);
  }

  function started(c: Control, g: GameItem): Control {
    const key = turnKey(g, c);
    const endsAt = deadline(turnSecondsOf(g));
    return { ...c, turn: key && endsAt ? { key, endsAt, left: 0 } : null };
  }

  function paused(c: Control): Control {
    if (!c.turn?.endsAt) return c;
    const left = c.turn.endsAt - Date.now() - offset.current;
    return { ...c, turn: { ...c.turn, endsAt: 0, left: Math.max(1, left) } };
  }

  /** Start, pause or carry on. */
  function toggleTurn(g: GameItem): void {
    update((c) => {
      const t = turnOf(g, c);
      if (t?.endsAt) return paused(c);
      if (!t?.left) return started(c, g);
      const endsAt = Date.now() + offset.current + t.left;
      return { ...c, turn: { ...t, endsAt, left: 0 } };
    });
  }

  function setPhase(phase: "open" | "closed"): void {
    update((c) => {
      if (!c.ask || c.ask.phase === phase) return c;
      // Reopened, it gets the whole time again.
      const endsAt = phase === "open" ? deadline(c.ask.seconds ?? 0) : 0;
      return { ...c, ask: { ...c.ask, phase, endsAt } };
    });
  }

  function update(fn: (c: Control) => Control): void {
    const prev = ref.current;
    if (!prev) return;
    const next = fn(prev);
    if (next === prev) return;
    ref.current = next;
    setControl(next);
    void saveControl(db, next);
    void publishStage(db, stageOf(show, next, ++rev.current));
  }

  if (!control) return <div class="card muted">Carregant…</div>;

  const t = totals(show, control);
  const current = show.order[control.step];
  const game = control.scene === "game" && isGame(current) ? current : null;

  // Which of the presenter's texts it is time for.
  const now = game && progressOf(control, game);
  const atStart = !!now && (now.type === "donut" || now.index === 0);
  const atEnd =
    !!now &&
    game.type !== "donut" &&
    now.type !== "donut" &&
    now.index >= game.items.length;

  function go(scene: SceneKind, step = control!.step): void {
    update((c) => ({ ...cleared(paused(c)), scene, step }));
  }

  function setProgress<P extends GameProgress>(
    g: GameItem,
    fn: (p: P) => P,
  ): void {
    let ruling: ReturnType<typeof newRuling> = null;
    let settled = "";
    update((c) => {
      const before = progressOf(c, g) as P;
      const after = fn(before);
      if (after === before) return c;
      // On to another question: the last one's result has been seen.
      const moved =
        "index" in before && "index" in after && before.index !== after.index;
      const next = {
        ...(moved ? cleared(c) : c),
        progress: { ...c.progress, [g.id]: after },
      };
      ruling = newRuling(g, before, after);
      // The bell starts the clock, and so does the rebound.
      if (
        before.type === "song" &&
        after.type === "song" &&
        after.buzzed >= 0 &&
        after.buzzed !== before.buzzed
      )
        return started(next, g);
      const shown =
        "revealed" in before &&
        "revealed" in after &&
        after.revealed &&
        !before.revealed;
      // A song that goes to the rebound is ruled but not over.
      const over = "revealed" in after && after.revealed && (ruling || shown);
      if (over && g.type !== "donut" && "index" in after)
        settled = g.items[after.index]?.id ?? "";
      return ruling || shown ? { ...next, turn: null } : next;
    });
    if (ruling) cues.play(ruling);
    if (settled) settle(settled);
  }

  /** The contestant's answer is in: the public's question can be resolved. */
  function settle(question: string): void {
    const ask = ref.current?.ask;
    if (ask && ask.phase !== "revealed" && ask.question === question)
      void reveal();
  }

  /** Without the public's question, once its result has been shown. */
  function cleared(c: Control): Control {
    return c.ask?.phase === "revealed" ? { ...c, ask: null } : c;
  }

  function donutRuled(question: string, running: boolean): void {
    // Another letter already: this is no longer about the one on screen.
    update(cleared);
    settle(question);
    const id = ref.current?.ask?.id;
    // The clock runs on, so the result cannot cover the board for long.
    if (id && running)
      setTimeout(
        () => update((c) => (c.ask?.id === id ? cleared(c) : c)),
        4000,
      );
  }

  function showVotes(): void {
    update((c) =>
      c.ask
        ? {
            ...c,
            ask: {
              ...c.ask,
              phase: "votes",
              votes: votesOf(c.ask, latest.current.answers),
            },
          }
        : c,
    );
  }

  function openAsk(spec: AskSpec): void {
    const seconds = game?.askSeconds ?? ASK_SECONDS;
    update((c) => {
      const seq = c.askSeq + 1;
      const wildcards: Control["wildcards"] = [...c.wildcards];
      if (spec.wildcard && spec.seat >= 0)
        wildcards[spec.seat] = Math.min(WILDCARDS, wildcards[spec.seat] + 1);
      return {
        ...paused(c),
        askSeq: seq,
        wildcards,
        ask: {
          id: `a${seq}_${Date.now().toString(36)}`,
          question: spec.question,
          kind: spec.kind,
          seat: spec.seat,
          heading: spec.heading,
          prompt: spec.prompt,
          options: spec.options,
          expected: spec.expected,
          phase: "open",
          seconds,
          endsAt: deadline(seconds),
          overrides: {},
          scored: false,
          result: null,
        },
      };
    });
  }

  /** By hand: one more spent, or one given back. */
  function changeWildcards(seat: number, delta: number): void {
    update((c) => {
      const w: Control["wildcards"] = [...c.wildcards];
      w[seat] = Math.max(0, Math.min(WILDCARDS, w[seat] + delta));
      return { ...c, wildcards: w };
    });
  }

  function adjust(g: GameItem, seat: number, delta: number): void {
    update((c) => {
      const a: [number, number] = [...(c.adjust[g.id] ?? [0, 0])];
      a[seat] += delta;
      return { ...c, adjust: { ...c.adjust, [g.id]: a } };
    });
  }

  /**
   * Show the result and hand out the points. Also runs when a verdict changes
   * after the reveal, to correct both.
   */
  async function reveal(): Promise<void> {
    const ask = ref.current?.ask;
    if (!ask) return;
    const { answers, players } = latest.current;
    const result = resultOf(ask, answers);
    update((c) =>
      c.ask
        ? { ...c, ask: { ...c.ask, phase: "revealed", scored: true, result } }
        : c,
    );
    try {
      await db.update("", scoringWrites(show, ask, answers, players));
      setScoreFailed(false);
    } catch (err) {
      console.error("[live] scoring failed", err);
      setScoreFailed(true);
    }
  }

  function override(key: string, value: boolean): void {
    update((c) =>
      c.ask
        ? {
            ...c,
            ask: {
              ...c.ask,
              overrides: { ...c.ask.overrides, [key]: value },
            },
          }
        : c,
    );
    if (ref.current?.ask?.phase === "revealed") void reveal();
  }

  const wildcardsLeft: [number, number] = [
    WILDCARDS - control.wildcards[0],
    WILDCARDS - control.wildcards[1],
  ];
  const common = {
    show,
    openAsk,
    asking: !!control.ask,
    wildcardsLeft,
    cues,
  };

  return (
    <div class="live">
      <aside class="live-left">
        <section class="card">
          <h2>Sessió</h2>
          {props.isOpen ? (
            <div class="open-badge">● OBERTA A LES PANTALLES</div>
          ) : (
            <button class="primary" onClick={props.onOpen}>
              Obre aquesta sessió a les pantalles
            </button>
          )}
        </section>
        <section class="card">
          <h2>Pantalla</h2>
          <ol class="order">
            <li
              class={control.scene === "lobby" ? "here" : ""}
              onClick={() => go("lobby")}
            >
              Inici · QR
            </li>
            {show.order.map((item, i) => {
              const here =
                (control.scene === "game" || control.scene === "break") &&
                control.step === i;
              return (
                <li
                  key={item.id}
                  class={`${here ? "here" : ""} ${item.type === "break" ? "brk" : ""}`}
                  onClick={() =>
                    go(item.type === "break" ? "break" : "game", i)
                  }
                >
                  {item.type === "break"
                    ? `Publicitat · ${item.label}`
                    : item.title || GAME_LABEL[item.type]}
                </li>
              );
            })}
            <li
              class={control.scene === "scores" ? "here" : ""}
              onClick={() => go("scores")}
            >
              Recompte final
            </li>
            <li
              class={control.scene === "winner" ? "here" : ""}
              onClick={() => go("winner")}
            >
              Guanyador
            </li>
            <li
              class={control.scene === "publicWinner" ? "here" : ""}
              onClick={() => go("publicWinner")}
            >
              Guanyador del públic
            </li>
          </ol>
          {control.scene === "winner" && (
            <button
              class="primary wide"
              onClick={() =>
                update((c) => ({ ...c, winnerRevealed: !c.winnerRevealed }))
              }
            >
              {control.winnerRevealed
                ? "Amaga el guanyador"
                : "🏆 Revela el guanyador"}
            </button>
          )}
          {control.scene === "publicWinner" && (
            <button
              class="primary wide"
              onClick={() =>
                update((c) => ({
                  ...c,
                  publicWinnerRevealed: !c.publicWinnerRevealed,
                }))
              }
            >
              {control.publicWinnerRevealed
                ? "Amaga el guanyador del públic"
                : "🏆 Revela el guanyador del públic"}
            </button>
          )}
          <button
            class="sm danger wide"
            onClick={() => {
              if (
                confirm(
                  "Vols començar el programa de zero? S'esborren totes les puntuacions dels concursants.",
                )
              ) {
                update(() => newControl(show));
              }
            }}
          >
            Reinicia el programa
          </button>
        </section>
      </aside>

      <main class="live-main">
        {control.scene === "game" && game ? (
          <section class="card">
            <h2>{game.title || GAME_LABEL[game.type]}</h2>
            <ReadOut game={game} place="intro" open={atStart} />
            {turnSecondsOf(game) > 0 && !atEnd && (
              <TurnBar
                seconds={turnSecondsOf(game)}
                turn={turn}
                left={turnLeft}
                waiting={!turnKey(game, control)}
                onToggle={() => toggleTurn(game)}
                onRestart={() => update((c) => started(c, game))}
              />
            )}
            {game.type === "spelling" && (
              <SpellingControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "song" && (
              <SongControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "quote" && (
              <QuoteControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "donut" && (
              <DonutControl
                {...common}
                onRuled={donutRuled}
                onPassed={(question) =>
                  update((c) =>
                    c.ask?.question === question ? { ...c, ask: null } : c,
                  )
                }
                onStart={() => update(cleared)}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            <ReadOut game={game} place="outro" open={atEnd} />
          </section>
        ) : (
          <section class="card">
            <h2>A la pantalla</h2>
            <div class="ctl-big">
              {control.scene === "lobby" && "Inici · QR per unir-se"}
              {control.scene === "break" &&
                `Publicitat · ${current?.type === "break" ? current.label : ""}`}
              {control.scene === "scores" && "Recompte final"}
              {control.scene === "winner" &&
                (control.winnerRevealed
                  ? "Guanyador revelat"
                  : "Guanyador (amagat)")}
              {control.scene === "publicWinner" &&
                (control.publicWinnerRevealed
                  ? "Guanyador del públic revelat"
                  : "Guanyador del públic (amagat)")}
            </div>
            {control.scene === "publicWinner" && (
              <p>{publicWinnerNote(publicWinners(players))}</p>
            )}
            <p class="muted">Tria una prova a l'esquerra per portar-la.</p>
          </section>
        )}

        {control.ask && (
          <AskPanel
            control={control}
            answers={answers}
            players={players}
            left={left}
            contestant={
              // After a rebound it is the other one who answers.
              show.players[
                now?.type === "song" && now.buzzed >= 0
                  ? now.buzzed
                  : control.ask.seat
              ] ?? ""
            }
            onPhase={setPhase}
            onVotes={showVotes}
            scoreFailed={scoreFailed}
            onOverride={override}
            onReveal={() => void reveal()}
            onClear={() => update((c) => ({ ...c, ask: null }))}
          />
        )}
      </main>

      <aside class="live-right">
        {cueVideos}
        {now?.type === "donut" && <DonutKeys show={show} />}
        <section class="card">
          <h2>Concursants</h2>
          {[0, 1].map((s) => (
            <div class="contestant" key={s}>
              <div class="row">
                <b class="grow">{show.players[s]}</b>
                <span class="total">{t[s]}</span>
              </div>
              <div class="wild-dashes">
                {Array.from({ length: WILDCARDS }, (_, i) => {
                  const spent = i < control.wildcards[s];
                  return (
                    <button
                      key={i}
                      class={spent ? "spent" : ""}
                      title={
                        spent
                          ? "Comodí gastat — clica per tornar-ne un"
                          : "Comodí del públic — clica per gastar-ne un"
                      }
                      onClick={() => changeWildcards(s, spent ? -1 : 1)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
          <table class="pts">
            <tbody>
              {show.order.filter(isGame).map((g) => {
                const pts = gamePoints(g, control);
                return (
                  <tr key={g.id}>
                    <td>{g.title || GAME_LABEL[g.type]}</td>
                    {[0, 1].map((s) => (
                      <td key={s} class="nowrap">
                        <button class="xs" onClick={() => adjust(g, s, -1)}>
                          −
                        </button>
                        <b>{pts[s]}</b>
                        <button class="xs" onClick={() => adjust(g, s, 1)}>
                          +
                        </button>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section class="card">
          <h2>
            Públic · {Object.keys(players).length}{" "}
            {Object.keys(players).length === 1 ? "connectat" : "connectats"}
          </h2>
          <ol class="board">
            {leaderboard(players, 15).map((p) => (
              <li key={p.id}>
                <span class="grow">{p.name}</span>
                <b>{p.points}</b>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}

/** For the admin's eyes, so a tie can be announced as one. */
function publicWinnerNote(who: { name: string; points: number }[]): string {
  if (!who.length) return "Ningú del públic no té punts.";
  const names = listNames(who.map((p) => p.name));
  const points = pointsLabel(who[0].points);
  return who.length === 1
    ? `Guanya ${names}, amb ${points}.`
    : `Empat a ${points}: ${names}.`;
}

/** The contestant's clock, and the one key that runs it. */
function TurnBar(props: {
  /** What it starts from. */
  seconds: number;
  turn: TurnClock | null;
  left: number | null;
  /** A song nobody has rung the bell for. */
  waiting: boolean;
  onToggle: () => void;
  onRestart: () => void;
}) {
  const { turn, waiting } = props;
  const running = !!turn?.endsAt;
  const over = !!turn && !running && !turn.left;
  const left = !turn
    ? props.seconds
    : running
      ? (props.left ?? props.seconds)
      : Math.ceil(turn.left / 1000);
  useKeys({ t: () => !waiting && props.onToggle() }, [waiting, props.onToggle]);

  return (
    <div class="row turn-bar">
      <span class={`turn-left ${turn && left <= WARN_AT ? "last" : ""}`}>
        {over ? "Temps!" : `${left} s`}
      </span>
      <button
        class={running ? "" : "primary"}
        disabled={waiting}
        onClick={props.onToggle}
      >
        {running
          ? "⏸ Atura el temps"
          : over
            ? "↺ Torna a començar"
            : turn
              ? "▶ Continua"
              : "▶ Engega el temps"}{" "}
        <kbd>T</kbd>
      </button>
      {turn && !over && (
        <button onClick={props.onRestart}>↺ Torna a començar</button>
      )}
      {waiting && <span class="muted">Comença quan algú pica.</span>}
    </div>
  );
}

/** Shows what a click does, not what the answer is: the green text says that. */
function VerdictButton(props: {
  right: boolean;
  /** The admin has overruled the automatic marking. */
  changed: boolean;
  disabled?: boolean;
  onChange: (right: boolean) => void;
}) {
  return (
    <button
      class={`verdict ${props.changed ? "changed" : ""}`}
      title={props.right ? "Marca com a dolenta" : "Marca com a bona"}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.right)}
    >
      {props.right ? "❌" : "✅"}
    </button>
  );
}

function AskPanel(props: {
  control: Control;
  answers: Record<string, Answer>;
  players: Record<string, Player>;
  scoreFailed: boolean;
  /** Seconds left to answer, null for no limit. */
  left: number | null;
  onPhase: (phase: "open" | "closed") => void;
  /** Who asked the public. */
  contestant: string;
  onVotes: () => void;
  onOverride: (key: string, value: boolean) => void;
  onReveal: () => void;
  onClear: () => void;
}) {
  const ask = props.control.ask!;
  const groups = groupAnswers(ask, props.answers);
  const total = Object.keys(props.answers).length;
  const right = groups
    .filter((g) => g.correct)
    .reduce((n, g) => n + g.count, 0);
  const locked = ask.phase === "revealed";

  return (
    <section class="card ask-panel">
      <h2>👥 Pregunta al públic · {ask.heading}</h2>
      <div class="ctl-text">{ask.prompt}</div>
      <div class="muted">
        Resposta bona:{" "}
        <b>
          {ask.kind === "quote"
            ? ask.options[ask.expected.option]
            : ask.expected.text}
        </b>
        {ask.kind === "song" && <> — {ask.expected.artist}</>}
      </div>
      <div class="ask-status">
        {ask.phase === "open"
          ? `● OBERTA${props.left === null ? "" : ` · ${props.left} s`}`
          : ask.phase === "closed"
            ? "TANCADA"
            : ask.phase === "votes"
              ? "RESPOSTES A LA PANTALLA"
              : "RESULTAT A LA PANTALLA"}{" "}
        · {total} respostes · {right} bones
      </div>
      <div class="row">
        {ask.phase === "open" && (
          <button class="primary" onClick={() => props.onPhase("closed")}>
            Tanca les respostes
          </button>
        )}
        {ask.phase === "closed" && (
          <>
            <button onClick={() => props.onPhase("open")}>Reobre</button>
            <button class="primary" onClick={props.onVotes}>
              Mostra què ha respost el públic
            </button>
          </>
        )}
        {ask.phase === "votes" && (
          <button onClick={props.onReveal}>
            Revela ara la resposta i dona els punts
          </button>
        )}
        <button class="danger" onClick={props.onClear}>
          {locked ? "Treu de la pantalla" : "Cancel·la"}
        </button>
      </div>
      {ask.phase === "votes" && (
        <p class="muted">
          Ara respon {props.contestant || "el concursant"}. Quan marquis si l'ha
          encertada, sortirà la resposta bona a la pantalla i el públic rebrà
          els punts.
        </p>
      )}
      {props.scoreFailed && (
        <div class="row warn-text">
          No s'han pogut desar els punts.
          <button class="sm" onClick={props.onReveal}>
            Torna-ho a provar
          </button>
        </div>
      )}
      {groups.length > 0 && (
        <table class="groups">
          <thead>
            <tr>
              <th>Resposta</th>
              {ask.kind === "song" && <th>Artista</th>}
              <th>Vots</th>
              {ask.kind !== "quote" && (
                <th>{ask.kind === "song" ? "Canvia el títol" : "Canvia"}</th>
              )}
              {ask.kind === "song" && <th>Canvia l'artista</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key}>
                <td class={g.correct ? "good" : ""}>{g.text || "—"}</td>
                {ask.kind === "song" && (
                  <td class={g.artistOk ? "good" : ""}>{g.artist || "—"}</td>
                )}
                <td>{g.count}</td>
                {ask.kind !== "quote" && (
                  <td>
                    <VerdictButton
                      right={g.correct}
                      changed={g.correct !== g.autoCorrect}
                      onChange={(v) => props.onOverride(g.key, v)}
                    />
                  </td>
                )}
                {ask.kind === "song" && (
                  <td>
                    <VerdictButton
                      right={g.artistOk}
                      changed={g.artistOk !== g.autoArtist}
                      disabled={!g.correct}
                      onChange={(v) => props.onOverride(`${g.key} ·artist`, v)}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
