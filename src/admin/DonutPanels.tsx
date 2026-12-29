import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { prompt, spokenClue, type Entry } from "../doc/types";
import { bindKeyboard, guideRows } from "../game/controls";
import type { SeatState } from "../game/match";
import { renamePlayers } from "../show/parse";
import type { Photos } from "../show/photos";
import { WILDCARDS, type Show } from "../show/types";
import { WildcardIcon } from "../ui/WildcardIcon";
import { CallButton } from "./Scoreboard";
import { useKeys, type AskSpec } from "./Controllers";
import { Panel, type Desk } from "./Panels";
import { donutConfig, letterOf, type Round } from "./round";

/**
 * The donut in Directe: the letter being asked, both roscos and both
 * contestants, all of it there whatever prova is on.
 */
export function DonutPanels(props: {
  show: Show;
  round: Round | null;
  desk: Desk;
  /** On the big screen, so the keys are for it. */
  onStage: boolean;
  onPutOnStage: () => void;
  asking: boolean;
  openAsk: (spec: AskSpec) => void;
  photos: Photos;
  wildcards: [number, number];
  onWildcards: (seat: number, delta: number) => void;
  phoned: [boolean, boolean];
  onPhoned: (seat: number) => void;
  onShow: (show: Show) => void;
  /** What the presenter reads before and after. */
  intro: ComponentChildren;
  outro: ComponentChildren;
  /** Between the question and the roscos: the public's answers. */
  children: ComponentChildren;
}) {
  const { show, round, desk, onStage } = props;
  const [answers, setAnswers] = useState(true);
  const config = useMemo(
    () => donutConfig(show),
    [show.settings.donutWrongHandsOver],
  );

  function restart(): void {
    if (!round) return;
    round.match.stop();
    if (
      confirm(
        "Vols reiniciar el Donut? S'esborren les respostes dels dos donuts i els rellotges tornen al principi. No es pot desfer.",
      )
    )
      round.match.reset();
  }

  useEffect(() => {
    if (!round || !onStage) return;
    // Before the keys below, so that the first one is already heard.
    const unlock = () => round.unlock();
    window.addEventListener("keydown", unlock, true);
    const unbind = bindKeyboard({
      match: round.match,
      config,
      toggleAnswer: () => setAnswers((on) => !on),
      toggleMute: () => round.toggleMute(),
      showGuide: () => {},
      confirmReset: restart,
    });
    return () => {
      window.removeEventListener("keydown", unlock, true);
      unbind();
    };
  }, [round, onStage, config]);

  function askRoom(): void {
    if (!round || props.asking) return;
    const m = round.match;
    m.stop();
    const { entry } = m;
    if (!entry || m.snapshot.result) return;
    props.openAsk({
      question: letterOf(m),
      kind: "word",
      seat: m.snapshot.turn,
      heading: prompt(entry).toUpperCase(),
      prompt: entry.clue,
      options: [],
      expected: { text: entry.answer, artist: "", option: -1 },
      wildcard: false,
    });
  }
  useKeys({ k: () => onStage && askRoom() });

  /** A click is as good as a key to let the page sound. */
  const act = (run: (r: Round) => void) => () => {
    if (!round) return;
    round.unlock();
    run(round);
  };

  function goTo(seat: number): void {
    const m = round?.match;
    if (!m) return;
    m.stop();
    if (m.snapshot.turn !== seat) m.switchSeat();
  }

  const state = round?.match.snapshot;
  const seat = state?.seats[state.turn];
  const entry = round?.match.entry;

  return (
    <>
      {round && state && seat && (
        <Panel id="donut" desk={desk} class={`donut ${onStage ? "" : "off"}`}>
          {props.intro}
          {!onStage && (
            <div class="row off-stage">
              <span class="muted grow">
                El Donut no és a la pantalla gran: les tecles són per al que hi
                ha.
              </span>
              <button class="sm" onClick={props.onPutOnStage}>
                Posa'l a la pantalla
              </button>
            </div>
          )}
          {state.result || seat.done || !entry ? (
            <div class="donut-over">
              <p>
                {state.result
                  ? `FI DE LA RONDA · ${state.result.reason}`
                  : seat.remainingMs <= 0
                    ? "TEMPS ESGOTAT"
                    : "DONUT COMPLETAT"}
              </p>
              <p>
                {seat.player} · {seat.correct} correctes · {seat.wrong}{" "}
                incorrectes · {pending(seat)} pendents
              </p>
              <button onClick={act((r) => r.match.undo())}>
                Desfés <kbd>Z</kbd>
              </button>
            </div>
          ) : (
            <>
              <div class="donut-turn">
                TORN DE {seat.player.toUpperCase()} ·{" "}
                <Clock round={round} seat={state.turn} />
              </div>
              <div class="donut-letter">{entry.letter}</div>
              <div class="donut-clue">{spokenClue(entry)}</div>
              <div class="donut-answer">
                Resposta: <b>{answers ? entry.answer || "—" : "amagada"}</b>
              </div>
              <div class="donut-rule">
                <button class="ok" onClick={act((r) => r.match.markCorrect())}>
                  ✓ CORRECTE (C / ←)
                </button>
                <button class="ko" onClick={act((r) => r.match.markWrong())}>
                  ✕ INCORRECTE (X / →)
                </button>
                <button class="next" onClick={act((r) => r.match.pass())}>
                  CANVIDEMOT (ESPAI)
                </button>
              </div>
            </>
          )}
          <div class="row donut-more">
            <button onClick={act((r) => r.match.toggleClock())}>
              {state.running ? "PAUSA TOTAL (P)" : "COMENÇAR / REPRENDRE (P)"}
            </button>
            <button onClick={act((r) => r.match.switchSeat())}>
              CANVI MANUAL (TAB)
            </button>
            <button onClick={act((r) => r.match.undo())}>DESFÉS (Z)</button>
            <button class="wild" disabled={props.asking} onClick={askRoom}>
              👥 PREGUNTA AL PÚBLIC (K)
            </button>
            <button onClick={restart}>REINICIA EL DONUT</button>
          </div>
          {props.outro}
        </Panel>
      )}

      {props.children}

      {round && state && (
        <div class="two">
          {[0, 1].map((s) => (
            <Panel key={s} id={`rosco${s}`} desk={desk}>
              <b>
                Donut {s + 1} · {show.players[s]}
              </b>
              <Rosco
                seat={state.seats[s]}
                active={state.turn === s && !state.result}
              />
            </Panel>
          ))}
        </div>
      )}

      <div class="two">
        {[0, 1].map((s) => (
          <Panel
            key={s}
            id={`player${s}`}
            desk={desk}
            class={state?.turn === s && onStage ? "active" : ""}
          >
            <div class="player-head">
              {props.photos[s] && <img src={props.photos[s]} alt="" />}
              <NameInput
                value={show.players[s]}
                label={`Nom del concursant ${s + 1}`}
                fallback={`Concursant ${s + 1}`}
                onChange={(name) => {
                  const players: Show["players"] = [...show.players];
                  players[s] = name;
                  props.onShow(renamePlayers(show, players));
                }}
              />
            </div>
            {round && state && (
              <>
                <div class="player-clock">
                  <Clock round={round} seat={s} />
                </div>
                <div class="player-stats">
                  ✓ <b>{state.seats[s].correct}</b> · ✕{" "}
                  <b>{state.seats[s].wrong}</b> · pendents{" "}
                  <b>{pending(state.seats[s])}</b>
                </div>
              </>
            )}
            <div class="row">
              <span class="muted">Comodins del públic</span>
              <div class="wild-dashes">
                {Array.from({ length: WILDCARDS }, (_, i) => {
                  const spent = i < props.wildcards[s];
                  return (
                    <button
                      key={i}
                      title={
                        spent
                          ? "Comodí gastat — clica per tornar-ne un"
                          : "Comodí del públic — clica per gastar-ne un"
                      }
                      onClick={() => props.onWildcards(s, spent ? -1 : 1)}
                    >
                      <WildcardIcon kind="public" spent={spent} />
                    </button>
                  );
                })}
              </div>
              <b>{WILDCARDS - props.wildcards[s]}</b>
            </div>
            <div class="row">
              <span class="muted">Comodí de la trucada</span>
              <div class="wild-dashes">
                <CallButton
                  spent={props.phoned[s]}
                  onClick={() => props.onPhoned(s)}
                />
              </div>
            </div>
            {round && (
              <button class="wide" onClick={() => goTo(s)}>
                ANAR AL DONUT {s + 1}
              </button>
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}

function pending(seat: SeatState): number {
  return seat.entries.filter(
    (e, i) =>
      e.clue.trim() && ["open", "passed"].includes(seat.rulings[i] ?? "open"),
  ).length;
}

/** Looks at the clock itself, so the page is not drawn again ten times a second. */
function Clock(props: { round: Round; seat: number }) {
  const [, look] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => look((n) => n + 1), 200);
    return () => clearInterval(timer);
  }, []);
  const ms = props.round.match.snapshot.seats[props.seat]?.remainingMs ?? 0;
  const s = Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <span class={`clock ${s <= 10 ? "last" : ""}`}>
      {two(Math.floor(s / 60))}:{two(s % 60)}
    </span>
  );
}

/** Every letter, coloured by how it went; pointing at one says what it asks. */
function Rosco(props: { seat: SeatState; active: boolean }) {
  const { seat } = props;
  const [tip, setTip] = useState<{ e: Entry; x: number; y: number } | null>(
    null,
  );
  return (
    <div class="rosco" onPointerLeave={() => setTip(null)}>
      {seat.entries.map((e, i) => (
        <i
          key={e.id}
          class={`${seat.rulings[i]} ${props.active && seat.index === i ? "here" : ""} ${e.clue.trim() ? "" : "empty"}`}
          onPointerMove={(ev) => setTip({ e, x: ev.clientX, y: ev.clientY })}
        >
          {e.letter}
        </i>
      ))}
      {tip && (
        <div
          class="rosco-tip"
          style={{
            // On the side with room for it.
            [tip.x > innerWidth / 2 ? "right" : "left"]: `${
              (tip.x > innerWidth / 2 ? innerWidth - tip.x : tip.x) + 16
            }px`,
            [tip.y > innerHeight / 2 ? "bottom" : "top"]: `${
              (tip.y > innerHeight / 2 ? innerHeight - tip.y : tip.y) + 16
            }px`,
          }}
        >
          <small>Lletra {tip.e.letter}</small>
          <div>{spokenClue(tip.e) || "Sense pista"}</div>
          <div class="muted">
            Resposta: <b>{tip.e.answer || "—"}</b>
          </div>
        </div>
      )}
    </div>
  );
}

/** Written as it is typed; left blank, it gets a name to go by. */
function NameInput(props: {
  value: string;
  label: string;
  fallback: string;
  onChange: (name: string) => void;
}) {
  return (
    <input
      class="player-name"
      type="text"
      value={props.value}
      aria-label={props.label}
      onInput={(e) => props.onChange(e.currentTarget.value)}
      onBlur={(e) => {
        const name = e.currentTarget.value.trim() || props.fallback;
        if (name !== props.value) props.onChange(name);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** The donut's keys, off the table they are read from. */
export function donutKeys(show: Show): [string, string][] {
  return [
    ...guideRows(donutConfig(show))
      .filter((k) => k.label !== "H")
      .map((k): [string, string] => [k.label, k.description]),
    ["K", "atura el temps i pregunta al públic"],
  ];
}
