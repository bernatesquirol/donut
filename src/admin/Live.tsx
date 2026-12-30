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
import { newRuling, type NewRuling } from "../show/ruling";
import {
  ASK_SECONDS,
  asksPublic,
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
} from "../show/types";
import {
  QuoteControl,
  SongControl,
  SpellingControl,
  type AskSpec,
} from "./Controllers";
import type { Emit } from "./CueSounds";
import { DonutPanels, donutKeys } from "./DonutPanels";
import { Panel, useDesk } from "./Panels";
import {
  FlatProva,
  isAt,
  lightStopsOf,
  Line,
  LineKeys,
  Prova,
  stopsOf,
  useFollow,
  type Stop,
} from "./Programme";
import { letterOf, useRound } from "./round";
import { RuleButtons, SongButtons, Totals, type Asked } from "./Scoreboard";

/**
 * The show, running, as one document: the programme from the entrance to the last
 * winner, every question in its place, and the controls opened where it is.
 * The points are at the foot, and the boxes can be moved.
 *
 * With the light big screen, which shows no question, none of them is "on"
 * either: all are ruled in place, in any order.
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
  /** Fire a sound in every admin page. */
  emit: Emit;
}) {
  const { db, show, emit } = props;
  const [control, setControl] = useState<Control | null>(null);
  const ref = useRef<Control | null>(null);
  /** As it is in the database, which another admin may have changed. */
  const stored = useRef<Control | null>(null);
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
        stored.current = saved;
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

  const onTable = control?.scene === "game" ? show.order[control.step] : null;

  /** Sound the warning and the end of a clock, and do what its end does. */
  function useAlarm(seconds: number | null, onEnd: () => void): void {
    const before = useRef<number | null>(null);
    useEffect(() => {
      const was = before.current;
      before.current = seconds;
      if (seconds === null) return;
      const ends = seconds === 0;
      const warns =
        !ends && was !== null && was > WARN_AT && seconds <= WARN_AT;
      if (!ends && !warns) return;
      const clock = ref.current?.ask;
      // Another admin may have closed this question, or gone on to the next:
      // its clock must not sound in every page, nor its end undo that.
      if (stored.current) {
        ref.current = stored.current;
        setControl(stored.current);
      }
      const now = ref.current?.ask;
      if (now?.id !== clock?.id || now?.endsAt !== clock?.endsAt) return;
      // The same from every admin with this clock, so it is heard once.
      const id = `${clock?.id}_${clock?.endsAt}`;
      if (ends) {
        // Already over when the page loaded: nothing to announce.
        if (was) emit("timeup", `${id}_timeup`);
        onEnd();
      } else {
        emit("warning", `${id}_warning`);
      }
    }, [seconds]);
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
    emit,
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
  /** No question is on the big screen, so none is picked out here. */
  const flat = !!show.settings.lightScreen && !framed;
  const onIndex =
    control && onTable && isGame(onTable) && onTable.type !== "donut"
      ? (progressOf(control, onTable) as { index: number }).index
      : 0;
  useFollow(
    `${control?.scene} ${control?.step} ${onIndex} ${askId}`,
    // Framed, it would scroll the page around it too.
    !!control && !framed && !flat,
  );

  if (!control) return <div class="card muted">Carregant…</div>;

  /** Open to the public. */
  const live = props.isOpen && !!control.code;
  const current = show.order[control.step];
  const game = control.scene === "game" && isGame(current) ? current : null;

  function go(scene: SceneKind, step = control!.step): void {
    update((c) => ({ ...cleared(c), scene, step }));
  }

  const stops = flat ? lightStopsOf(show) : stopsOf(show);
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
    let ruled: NewRuling | null = null;
    let settled = "";
    update((c) => {
      const before = progressOf(c, g) as P;
      const after = fn(before);
      if (after === before) return c;
      ruled = newRuling(g, before, after);
      const next = { ...c, progress: { ...c.progress, [g.id]: after } };
      if (g.type === "donut" || !("index" in before) || !("index" in after))
        return next;
      if (flat) {
        if (!ruled) return next;
        const id = g.items[ruled.index]?.id ?? "";
        if (ruled.ruling) settled = id;
        // On to another question: the last one's result has been seen.
        return c.ask?.question === id ? next : cleared(next);
      }
      // Whatever is on, ruling what the public was asked gives its result.
      const about = ruled?.ruling ? g.items[ruled.index]?.id : undefined;
      if (about && c.ask?.question === about) settled = about;
      const here = ruled?.index === after.index ? ruled.ruling : null;
      const shown = after.revealed && !before.revealed;
      if (after.revealed && (here || shown))
        settled = g.items[after.index]?.id ?? "";
      return before.index !== after.index ? cleared(next) : next;
    });
    const { ruling, index } = (ruled as NewRuling | null) ?? {};
    // The rest are corrections, away from the question that is on.
    const now = progressOf(ref.current!, g);
    if (ruling && (flat || ("index" in now && now.index === index)))
      emit(ruling);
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

  /** `step`: the prova it is from, which has to be what is on. */
  function openAsk(spec: AskSpec, step?: number): void {
    const seconds = spec.seconds ?? ASK_SECONDS;
    update((c) => {
      const seq = c.askSeq + 1;
      const wildcards: Control["wildcards"] = [...c.wildcards];
      if (spec.wildcard && spec.seat >= 0)
        wildcards[spec.seat] = Math.min(WILDCARDS, wildcards[spec.seat] + 1);
      return {
        ...c,
        ...(step === undefined ? {} : { scene: "game" as const, step }),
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

  // Ruling the contestant from the public's panel, wherever the question is.
  const askedAbout = control.ask?.question;
  const askedIn = show.order.find(
    (g): g is Asked =>
      isGame(g) &&
      g.type !== "donut" &&
      g.items.some((item) => item.id === askedAbout),
  );
  const askedIndex =
    askedIn?.items.findIndex((item) => item.id === askedAbout) ?? -1;
  const ruleDonut = (right: boolean) => () => {
    if (!round) return;
    if (right) round.match.markCorrect();
    else round.match.markWrong();
  };
  const askRule =
    askedIn?.type === "song" ? (
      <SongButtons
        show={show}
        control={control}
        setProgress={setProgress}
        game={askedIn}
        index={askedIndex}
      />
    ) : askedIn ? (
      <RuleButtons
        control={control}
        setProgress={setProgress}
        game={askedIn}
        index={askedIndex}
      />
    ) : round && letterOf(round.match) === askedAbout ? (
      <span class="doc-rule">
        <button class="sm" title="Correcte" onClick={ruleDonut(true)}>
          ✓
        </button>
        <button class="sm" title="Incorrecte" onClick={ruleDonut(false)}>
          ✕
        </button>
      </span>
    ) : null;

  // Over the page, always in sight: it is what has to be attended to. In the
  // start page's frame there is no room for that, and it goes in its place.
  const askPanel = control.ask && (
    <Panel
      id={framed ? "ask" : "askbar"}
      desk={desk}
      class={`ask-panel ${framed ? "" : "floating"}`}
    >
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
        rule={askRule}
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
      {framed && askPanel}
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
        onShow={props.onShow}
      >
        {framed && !other && askPanel}
      </DonutPanels>
      {onStage && !framed && !flat && (
        <div class="row doc-next">
          <button onClick={() => move(-1)}>{stops[at - 1]?.label}</button>
          <button class="primary" onClick={() => move(1)}>
            {stops[at + 1]?.label}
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
  show.order.forEach((item, step) => {
    if (!flat) return;
    if (item === donut) {
      endSheet();
      parts.push(donutPanels);
    } else if (!isGame(item)) {
      sheet.push(
        <div class="doc-line brk" key={item.id}>
          <h3>Publicitat · {item.label}</h3>
        </div>,
      );
    } else if (item.type !== "donut") {
      sheet.push(
        <FlatProva
          key={item.id}
          show={show}
          control={control}
          game={item}
          number={++number}
          setProgress={setProgress}
          onAdjust={adjust}
          onAsk={
            live && asksPublic(item) ? (spec) => openAsk(spec, step) : undefined
          }
          asking={!!control.ask}
          wildcardsLeft={wildcardsLeft}
        />,
      );
    }
  });
  for (const stop of flat ? [] : stops) {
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

  const sideMoved = ["sounds", "scenes", "keys", "public"].some(
    (id) => desk.places[id],
  );

  return (
    <div
      class={`live ${desk.moving || sideMoved ? "desk-moving" : ""} ${control.ask && !framed ? "asking" : ""}`}
    >
      {!framed && askPanel}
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
        {!game && !framed && !flat && (
          <LineKeys onMove={move} onReveal={winnerToggle} />
        )}
        {framed && !game && winnerToggle && (
          <Panel id="winner" desk={desk}>
            {winnerButton}
          </Panel>
        )}
        {parts}
        {!framed && (
          <Panel id="points" desk={desk} class="points">
            <Totals
              show={show}
              control={control}
              onWildcards={changeWildcards}
            />
          </Panel>
        )}
      </main>

      <aside class="live-side">
        <Panel id="sounds" desk={desk} class="screens">
          <h2>Sons</h2>
          <button
            class="wide"
            disabled={!!show.settings.cues?.applause?.off}
            title={
              show.settings.cues?.applause?.off
                ? "Desactivat a la preparació"
                : "Sona a totes les pàgines d'admin"
            }
            onClick={() => emit("applause")}
          >
            👏 APLAUDIMENTS
          </button>
        </Panel>
        {!framed && (
          <Panel id="scenes" desk={desk} class="screens">
            <h2>{flat ? "A la pantalla gran" : "Programa"}</h2>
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
        {(onStage || (!flat && (other || !framed))) && (
          <Panel id="keys" desk={desk}>
            <h2>Tecles</h2>
            <dl class="keys">
              {(other && !flat
                ? KEYS[other.type].filter(
                    ([k]) =>
                      (k !== "V" || !show.settings.lightScreen) &&
                      (k !== "K" || asksPublic(other)),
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
      </aside>
    </div>
  );
}

const WILD: [string, string] = ["K", "comodí del públic de qui respon"];

const LINE_KEYS: [string, string][] = [
  ["ESPAI", "el que ve ara"],
  ["V", "revela o amaga el guanyador"],
];

const KEYS: Record<Exclude<GameKind, "donut">, [string, string][]> = {
  spelling: [
    ["C", "correcte"],
    ["X", "incorrecte"],
    ["ESPAI", "paraula següent"],
    ["V", "mostra o amaga la paraula"],
    WILD,
  ],
  song: [
    ["ESPAI", "cançó següent"],
    ["V", "revela o amaga la cançó"],
  ],
  quote: [
    ["A  B", "què ha triat"],
    ["C", "correcte"],
    ["X", "incorrecte"],
    ["ESPAI", "frase següent"],
    WILD,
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
  /** The buttons that rule the contestant's answer to this same question. */
  rule: ComponentChildren;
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
      {ask.phase !== "open" && props.rule && (
        <div class="row ask-rule">
          <b>Què ha respost {props.contestant || "el concursant"}?</b>
          {props.rule}
          {!locked && (
            <span class="muted">
              En marcar-ho surt la resposta bona i el públic rep els punts.
            </span>
          )}
        </div>
      )}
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
