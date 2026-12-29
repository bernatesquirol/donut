import type { ComponentChildren } from "preact";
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
import { usePhotos } from "../show/photos";
import { stageOf } from "../show/stage";
import { listNames, pointsLabel } from "../show/words";
import {
  followControl,
  loadControl,
  newCode,
  publishStage,
  saveControl,
} from "../show/store";
import { newRuling, turnKey, turnOf, turnSecondsOf } from "../show/turn";
import {
  ASK_SECONDS,
  isGame,
  newControl,
  progressOf,
  WILDCARDS,
  type Answer,
  type Control,
  type DonutGame,
  type DonutProgress,
  type GameItem,
  type GameKind,
  type GameProgress,
  type Player,
  type SceneKind,
  type Show,
  type TurnClock,
} from "../show/types";
import {
  QuoteControl,
  SongControl,
  SpellingControl,
  useKeys,
  type AskSpec,
} from "./Controllers";
import { useCues } from "./CueSounds";
import { DonutPanels, donutKeys } from "./DonutPanels";
import { Panel, useDesk } from "./Panels";
import {
  isAt,
  Line,
  LineKeys,
  Prova,
  stopsOf,
  useFollow,
  type Stop,
} from "./Programme";
import { useRound } from "./round";
import { SongButtons, Totals, type Asked } from "./Scoreboard";
import { ReadOut } from "./TextBlocks";

/** Whether every question is listed, or only the one that is on. */
const OPEN_KEY = "donut.live.scoreDetail";

/**
 * The show, running, as one document: the programme from the entrance to the last
 * winner, every question in its place, and the controls opened where it is.
 * One key goes all the way down it. The points are at the side, over the
 * programme, and the boxes can be moved.
 *
 * Every action goes through `update`, which saves the control (so a reloaded
 * tab carries on) and publishes the stage the big screen and the phones read.
 */
export function Live(props: {
  db: Db;
  show: Show;
  onShow: (show: Show) => void;
  /** The screens are following this session, open to the public or not. */
  isOpen: boolean;
  /** Inside the start page: only the game that is on. */
  framed: boolean;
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

  // Closed, or started again, from another window: that run is over here too.
  // Carrying on with it would bring its code back.
  useEffect(
    () =>
      followControl(db, show.id, (saved) => {
        const mine = ref.current;
        if (!mine || mine.code === (saved?.code ?? "")) return;
        const next = saved ?? newControl(show);
        ref.current = next;
        setControl(next);
      }),
    [show.id],
  );

  // An edited show (renamed contestant, fixed answer) goes straight to the stage.
  useEffect(() => {
    if (ref.current)
      void publishStage(db, stageOf(show, ref.current, ++rev.current));
  }, [show]);

  const code = control?.code ?? "";
  useEffect(() => {
    latest.current.players = {};
    setPlayers({});
    if (!code) return;
    return db.on<Record<string, Player>>(paths.players(code), (v) => {
      latest.current.players = v ?? {};
      setPlayers(v ?? {});
    });
  }, [code]);

  const askId = control?.ask?.id ?? "";
  useEffect(() => {
    latest.current.answers = {};
    setAnswers({});
    setScoreFailed(false);
    if (!code || !askId) return;
    return db.on<Record<string, Answer>>(paths.answers(code, askId), (v) => {
      latest.current.answers = v ?? {};
      setAnswers(v ?? {});
    });
  }, [code, askId]);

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

  // The donut's round goes on by itself, whatever prova is on.
  const desk = useDesk();
  const photos = usePhotos(db, show.id);
  const onStage = onTable?.type === "donut" ? onTable : null;
  const donut =
    onStage ??
    show.order.find((i): i is DonutGame => i.type === "donut") ??
    null;
  const round = useRound(
    show,
    donut,
    // Not its code, which changes when the session is closed and opened.
    control ? String(control.startedAt ?? 0) : "",
    () => {
      const p = donut && ref.current && progressOf(ref.current, donut);
      return (p?.type === "donut" && p.round) || null;
    },
    cues,
    {
      onProgress: (patch, quiet) => {
        if (!donut) return;
        const put = (c: Control): Control => ({
          ...c,
          progress: {
            ...c.progress,
            [donut.id]: {
              ...(progressOf(c, donut) as DonutProgress),
              ...patch,
            },
          },
        });
        if (!quiet) return update(put);
        // Nothing anybody sees has changed.
        if (!ref.current) return;
        ref.current = put(ref.current);
        void saveControl(db, ref.current);
      },
      onRuled: donutRuled,
      onPassed: (question) =>
        update((c) => (c.ask?.question === question ? { ...c, ask: null } : c)),
      onStart: () => update(cleared),
    },
  );

  // Another session has taken the screens: no clock runs here for nobody.
  useEffect(() => {
    if (!props.isOpen) round?.match.stop();
  }, [props.isOpen]);

  /** From zero, for people nobody knows yet: with a code of its own. */
  async function restart(): Promise<void> {
    const code = live ? await newCode(db, show.id) : "";
    update(() => newControl(show, code));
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

  const { framed } = props;
  const [open, setOpen] = useState(
    () => localStorage.getItem(OPEN_KEY) !== "no",
  );
  const onIndex =
    control && onTable && isGame(onTable) && onTable.type !== "donut"
      ? (progressOf(control, onTable) as { index: number }).index
      : 0;
  useFollow(
    `${control?.scene} ${control?.step} ${onIndex} ${askId}`,
    // Framed, it would scroll the page around it too.
    !!control && !framed,
  );

  if (!control) return <div class="card muted">Carregant…</div>;

  /** Open to the public. */
  const live = props.isOpen && !!control.code;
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

  const stops = stopsOf(show);
  const at = stops.findIndex((stop) => isAt(stop, control));
  const visit = (stop: Stop) =>
    go(stop.scene, stop.step < 0 ? undefined : stop.step);
  /** Along the programme. The start page has its own way of doing that. */
  const move = (delta: 1 | -1) => {
    const stop = stops[at + delta];
    if (stop && !framed) visit(stop);
  };

  function pick(g: Asked, step: number, index: number): void {
    if (ref.current?.step !== step || ref.current.scene !== "game")
      go("game", step);
    setProgress(g, (q) =>
      !("index" in q) || q.index === index
        ? q
        : {
            ...q,
            index,
            revealed: false,
          },
    );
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
      const shown =
        "revealed" in before &&
        "revealed" in after &&
        after.revealed &&
        !before.revealed;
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

  /** Close the answers, if they still are open, and show what they say. */
  function showVotes(): void {
    update((c) =>
      c.ask
        ? {
            ...c,
            ask: {
              ...c.ask,
              phase: "votes",
              endsAt: 0,
              votes: votesOf(c.ask, latest.current.answers),
            },
          }
        : c,
    );
  }

  // An answer sent just before the close can get here after it: count it too.
  useEffect(() => {
    const shown = ref.current?.ask;
    if (shown?.phase !== "votes") return;
    // Fewer than shown: this page has just loaded and does not have them yet.
    if (Object.keys(answers).length > (shown.votes?.total ?? 0)) showVotes();
  }, [answers]);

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

  /** The call happens outside of here: this only marks it. */
  function togglePhoned(seat: number): void {
    update((c) => {
      const phoned: [boolean, boolean] = [...(c.phoned ?? [false, false])];
      phoned[seat] = !phoned[seat];
      return { ...c, phoned };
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
      await db.update(
        "",
        scoringWrites(show, ref.current!.code, ask, answers, players),
      );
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
    asking: !!control.ask || !live,
    wildcardsLeft,
    onLeave: framed ? undefined : move,
    nextLabel: stops[at + 1]?.label ?? "",
  };
  const other = game?.type === "donut" ? null : game;
  const count = Object.keys(players).length;

  const askPanel = control.ask && (
    <Panel id="ask" desk={desk} class="ask-panel">
      <AskPanel
        control={control}
        answers={answers}
        players={players}
        left={left}
        contestant={show.players[control.ask.seat] ?? ""}
        onReopen={() => setPhase("open")}
        onVotes={showVotes}
        scoreFailed={scoreFailed}
        onOverride={override}
        onReveal={() => void reveal()}
        onClear={() => update((c) => ({ ...c, ask: null }))}
      />
    </Panel>
  );

  const winnerToggle =
    control.scene === "winner"
      ? () => update((c) => ({ ...c, winnerRevealed: !c.winnerRevealed }))
      : control.scene === "publicWinner"
        ? () =>
            update((c) => ({
              ...c,
              publicWinnerRevealed: !c.publicWinnerRevealed,
            }))
        : undefined;
  const winnerButton = (
    <>
      {control.scene === "publicWinner" && (
        <p>{publicWinnerNote(publicWinners(players))}</p>
      )}
      <button class="primary" onClick={winnerToggle}>
        {control.scene === "winner"
          ? control.winnerRevealed
            ? "Amaga el guanyador"
            : "🏆 Revela el guanyador"
          : control.publicWinnerRevealed
            ? "Amaga el guanyador del públic"
            : "🏆 Revela el guanyador del públic"}{" "}
        <kbd>V</kbd>
      </button>
    </>
  );

  const controls = (g: Asked) => (
    <>
      {turnSecondsOf(g) > 0 && !atEnd && (
        <TurnBar
          seconds={turnSecondsOf(g)}
          turn={turn}
          left={turnLeft}
          onToggle={() => toggleTurn(g)}
          onRestart={() => update((c) => started(c, g))}
        />
      )}
      {g.type === "spelling" && (
        <SpellingControl
          {...common}
          key={g.id}
          game={g}
          progress={progressOf(control, g) as never}
          setProgress={(fn) => setProgress(g, fn)}
        />
      )}
      {g.type === "song" && (
        <SongControl
          {...common}
          key={g.id}
          game={g}
          progress={progressOf(control, g) as never}
          setProgress={(fn) => setProgress(g, fn)}
        >
          <SongButtons
            show={show}
            control={control}
            setProgress={setProgress}
            game={g}
            index={onIndex}
          />
        </SongControl>
      )}
      {g.type === "quote" && (
        <QuoteControl
          {...common}
          key={g.id}
          game={g}
          progress={progressOf(control, g) as never}
          setProgress={(fn) => setProgress(g, fn)}
        />
      )}
      {askPanel}
    </>
  );

  const donutPanels = (
    <div key="donut" class={`doc-donut ${onStage ? "doc-here" : ""}`}>
      <DonutPanels
        show={show}
        round={round}
        desk={desk}
        onStage={!!onStage}
        onPutOnStage={() => donut && go("game", show.order.indexOf(donut))}
        asking={!!control.ask || !live}
        openAsk={openAsk}
        photos={photos}
        wildcards={control.wildcards}
        onWildcards={changeWildcards}
        phoned={control.phoned ?? [false, false]}
        onPhoned={togglePhoned}
        onShow={props.onShow}
        intro={
          donut && (
            <ReadOut game={donut} place="intro" open={!framed || !!onStage} />
          )
        }
        outro={donut && <ReadOut game={donut} place="outro" open={!framed} />}
      >
        {!other && askPanel}
      </DonutPanels>
      {onStage && !framed && (
        <div class="row doc-next">
          <button onClick={() => move(-1)}>← {stops[at - 1]?.label}</button>
          <button class="primary" onClick={() => move(1)}>
            {stops[at + 1]?.label} →
          </button>
        </div>
      )}
    </div>
  );

  // The programme in order. The donut has boxes of its own: what comes before
  // and after it is one sheet each.
  const parts: ComponentChildren[] = [];
  let sheet: ComponentChildren[] = [];
  let sheets = 0;
  const endSheet = () => {
    if (!sheet.length) return;
    const id = `programme${sheets++ || ""}`;
    parts.push(
      <Panel key={id} id={id} desk={desk} class="doc">
        {sheet}
      </Panel>,
    );
    sheet = [];
  };
  let number = 0;
  for (const stop of stops) {
    const item =
      stop.scene === "game" || stop.scene === "break"
        ? show.order[stop.step]
        : undefined;
    const here = isAt(stop, control);
    if (item && isGame(item)) number++;
    if (framed && !(here && game)) continue;
    if (item && item === donut) {
      endSheet();
      parts.push(donutPanels);
    } else if (item && isGame(item) && item.type !== "donut") {
      sheet.push(
        <Prova
          key={item.id}
          show={show}
          control={control}
          game={item}
          number={number}
          here={here}
          live={props.isOpen}
          open={open || here}
          texts={
            framed
              ? { intro: atStart, outro: atEnd }
              : { intro: open || here, outro: open || here }
          }
          onGo={() => visit(stop)}
          onPick={(index) => pick(item, stop.step, index)}
          setProgress={setProgress}
          onAdjust={adjust}
        >
          {here && controls(item)}
        </Prova>,
      );
    } else {
      sheet.push(
        <Line
          key={item?.id ?? `${stop.scene}${stop.step}`}
          stop={stop}
          here={here}
          live={props.isOpen}
          onGo={() => visit(stop)}
        >
          {winnerToggle && winnerButton}
        </Line>,
      );
    }
  }
  endSheet();
  // With no donut, the contestants' boxes are still wanted.
  if (!donut && !framed) parts.push(donutPanels);

  const sideMoved = ["points", "scenes", "keys", "public"].some(
    (id) => desk.places[id],
  );

  return (
    <div class={`live ${desk.moving || sideMoved ? "desk-moving" : ""}`}>
      <main class="live-main">
        {!framed && (
          <>
            <div class="row live-tools">
              <span class="grow" />
              <button
                class={desk.moving ? "primary" : ""}
                onClick={() => desk.setMoving(!desk.moving)}
              >
                {desk.moving ? "ACABA DE MOURE" : "MOU ELS REQUADRES"}
              </button>
              <button onClick={desk.restore}>RESTAURA LES POSICIONS</button>
              <button
                class="restart"
                onClick={() => {
                  if (
                    confirm(
                      live
                        ? "Vols reiniciar la partida? Tot torna a zero i hi haurà un codi nou: el públic haurà de tornar a entrar."
                        : "Vols reiniciar la partida? Tot torna a zero.",
                    )
                  )
                    void restart();
                }}
              >
                REINICIA LA PARTIDA
              </button>
            </div>
          </>
        )}
        {!game && !framed && <LineKeys onMove={move} onReveal={winnerToggle} />}
        {framed && !game && winnerToggle && (
          <Panel id="winner" desk={desk}>
            {winnerButton}
          </Panel>
        )}
        {parts}
      </main>

      <aside class="live-side">
        {!framed && (
          <Panel id="points" desk={desk} class="points">
            <Totals
              show={show}
              control={control}
              open={open}
              onPhoned={togglePhoned}
              onToggle={() => {
                localStorage.setItem(OPEN_KEY, open ? "no" : "yes");
                setOpen(!open);
              }}
            />
          </Panel>
        )}
        {!framed && (
          <Panel id="scenes" desk={desk}>
            <h2>Programa</h2>
            <div class="scenes">
              {stops.map((stop, i) => (
                <button
                  key={i}
                  class={`tab ${i === at ? "selected" : ""} ${stop.scene === "break" ? "brk" : ""}`}
                  onClick={() => visit(stop)}
                >
                  {stop.label}
                </button>
              ))}
            </div>
          </Panel>
        )}
        {(other || onStage || !framed) && (
          <Panel id="keys" desk={desk}>
            <h2>Tecles</h2>
            <dl class="keys">
              {(other
                ? KEYS[other.type].filter(
                    ([k]) => k !== "V" || !show.settings.lightScreen,
                  )
                : onStage
                  ? donutKeys(show)
                  : LINE_KEYS
              ).map(([k, does]) => (
                <div key={k}>
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{does}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        )}
        <Panel id="public" desk={desk}>
          <h2>
            Públic · {count} {count === 1 ? "connectat" : "connectats"}
          </h2>
          <ol class="board">
            {leaderboard(players, 15).map((p) => (
              <li key={p.id}>
                <span class="grow">{p.name}</span>
                <b>{p.points}</b>
              </li>
            ))}
          </ol>
        </Panel>
        {cueVideos}
      </aside>
    </div>
  );
}

const STEPS: [string, string][] = [
  ["↓", "següent"],
  ["↑", "anterior"],
];
const CLOCK: [string, string] = ["P", "engega o atura el temps"];
const WILD: [string, string] = ["K", "comodí del públic de qui respon"];

const LINE_KEYS: [string, string][] = [
  ["↓", "el que ve ara"],
  ["↑", "l'anterior"],
  ["V", "revela o amaga el guanyador"],
];

const KEYS: Record<Exclude<GameKind, "donut">, [string, string][]> = {
  spelling: [
    ["C  ←", "correcte"],
    ["X  →", "incorrecte"],
    ["ESPAI", "paraula següent"],
    CLOCK,
    ["V", "mostra o amaga la paraula"],
    WILD,
    ...STEPS,
  ],
  song: [
    ["ESPAI", "cançó següent"],
    ["V", "revela o amaga la cançó"],
    ...STEPS,
  ],
  quote: [
    ["A  B", "què ha triat"],
    ["C  ←", "correcte"],
    ["X  →", "incorrecte"],
    ["ESPAI", "frase següent"],
    CLOCK,
    WILD,
    ...STEPS,
  ],
};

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
  onToggle: () => void;
  onRestart: () => void;
}) {
  const { turn } = props;
  const running = !!turn?.endsAt;
  const over = !!turn && !running && !turn.left;
  const left = !turn
    ? props.seconds
    : running
      ? (props.left ?? props.seconds)
      : Math.ceil(turn.left / 1000);
  useKeys({ p: props.onToggle, t: props.onToggle });

  return (
    <div class="row turn-bar">
      <span class={`turn-left ${turn && left <= WARN_AT ? "last" : ""}`}>
        {over ? "Temps!" : `${left} s`}
      </span>
      <button class={running ? "" : "primary"} onClick={props.onToggle}>
        {running
          ? "⏸ Atura el temps"
          : over
            ? "↺ Torna a començar"
            : turn
              ? "▶ Continua"
              : "▶ Engega el temps"}{" "}
        <kbd>P</kbd>
      </button>
      {turn && !over && (
        <button onClick={props.onRestart}>↺ Torna a començar</button>
      )}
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
  onReopen: () => void;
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
    <>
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
        {(ask.phase === "closed" || ask.phase === "votes") && (
          <button onClick={props.onReopen}>Reobre</button>
        )}
        {(ask.phase === "open" || ask.phase === "closed") && (
          <button class="primary" onClick={props.onVotes}>
            {ask.phase === "open"
              ? "Tanca i mostra què ha respost el públic"
              : "Mostra què ha respost el públic"}
          </button>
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
    </>
  );
}
