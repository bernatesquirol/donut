import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import {
  GAME_LABEL,
  isGame,
  progressOf,
  type Control,
  type GameItem,
  type GameProgress,
  type SceneKind,
  type Show,
} from "../show/types";
import { askFor, useKeys, type AskSpec } from "./Controllers";
import {
  HandCorrection,
  RuleButtons,
  SongButtons,
  type Asked,
} from "./Scoreboard";

/** A place in the programme: something the big screen can be showing. */
export interface Stop {
  scene: SceneKind;
  /**
   * Which item of the running order, -1 for what is around it. The logo comes
   * more than once: it has the step of the item it comes before.
   */
  step: number;
  /** The last item it covers, when it is the same screen for several. */
  to?: number;
  label: string;
}

/**
 * What the light big screen can be showing: the entrance, the logo, the two
 * contestants for as long as there are proves, and the donut.
 */
export function lightStopsOf(show: Show): Stop[] {
  const versus = show.players.join(" vs ");
  const out: Stop[] = [
    { scene: "lobby", step: -1, label: "Entrada · QR" },
    { scene: "logo", step: 0, label: "Logo" },
  ];
  show.order.forEach((item, step) => {
    const scene = isGame(item) ? "game" : "break";
    if (item.type === "donut") {
      const label = item.title || GAME_LABEL.donut;
      out.push({ scene, step, label });
      return;
    }
    const last = out[out.length - 1];
    if (last.to !== undefined) last.to = step;
    else out.push({ scene, step, to: step, label: versus });
  });
  if (show.order.length)
    out.push({ scene: "logo", step: show.order.length, label: "Logo final" });
  return out;
}

/** From the entrance to the last winner, in the order they come. */
export function stopsOf(show: Show): Stop[] {
  const around = (scene: SceneKind, label: string): Stop => ({
    scene,
    step: -1,
    label,
  });
  return [
    around("lobby", "Entrada · QR"),
    { scene: "logo", step: 0, label: "Logo" },
    ...show.order.flatMap((item, step): Stop[] => {
      if (!isGame(item))
        return [{ scene: "break", step, label: `Publicitat · ${item.label}` }];
      const label = item.title || GAME_LABEL[item.type];
      const stop: Stop = { scene: "game", step, label };
      return item.type === "donut"
        ? [stop, { scene: "logo", step: step + 1, label: "Logo" }]
        : [stop];
    }),
    around("scores", "Recompte final"),
    around("winner", "Guanyador"),
    around("publicWinner", "Guanyador del públic"),
  ];
}

export const isAt = (stop: Stop, control: Control): boolean =>
  stop.to !== undefined
    ? ["game", "break"].includes(control.scene) &&
      control.step >= stop.step &&
      control.step <= stop.to
    : stop.scene === control.scene &&
      (stop.step < 0 || stop.step === control.step);

/**
 * Keep what is on in sight as the programme moves along. Only when it is not:
 * a page that jumps at every key is worse than one that has to be scrolled.
 */
export function useFollow(where: string, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const here = document.querySelector(".doc-here");
    if (!here) return;
    const top =
      // The menu, which stays over the page.
      (document.querySelector(".admin-top")?.getBoundingClientRect().height ??
        0) + 12;
    const box = here.getBoundingClientRect();
    if (box.top >= top && box.bottom <= innerHeight) return;
    scrollTo({ top: scrollY + box.top - top, behavior: "smooth" });
  }, [where, on]);
}

/** Whether it is on the big screen, and the button that puts it there. */
function OnScreen(props: { here: boolean; live: boolean; onGo: () => void }) {
  return props.here ? (
    props.live ? (
      <span class="open-badge">● A LA PANTALLA</span>
    ) : (
      <span class="muted">NO ÉS A LA PANTALLA</span>
    )
  ) : (
    <button class="sm" onClick={props.onGo}>
      Posa-ho a la pantalla
    </button>
  );
}

/** A line of the programme with no questions: the logo, an ad break, a winner. */
export function Line(props: {
  stop: Stop;
  here: boolean;
  /** The screens are following this session. */
  live: boolean;
  onGo: () => void;
  children?: ComponentChildren;
}) {
  const { stop, here } = props;
  return (
    <div
      class={`doc-line ${here ? "doc-here" : ""} ${stop.scene === "break" ? "brk" : ""}`}
    >
      <div class="row">
        <h3 class="grow">{stop.label}</h3>
        <OnScreen here={here} live={props.live} onGo={props.onGo} />
      </div>
      {here && props.children}
    </div>
  );
}

/** The keys while there is no question on: along the programme. */
export function LineKeys(props: {
  onMove: (delta: 1 | -1) => void;
  onReveal?: () => void;
}) {
  useKeys({
    n: () => props.onMove(1),
    " ": () => props.onMove(1),
    v: () => props.onReveal?.(),
  });
  return null;
}

/**
 * A prova, written out: every question with its answer, and the
 * controls opened under the one that is on the big screen.
 */
export function Prova(props: {
  show: Show;
  control: Control;
  game: Asked;
  /** Its place among the proves, from 1. */
  number: number;
  here: boolean;
  live: boolean;
  onGo: () => void;
  /** Put this question on the big screen. */
  onPick: (index: number) => void;
  setProgress: <P extends GameProgress>(g: GameItem, fn: (p: P) => P) => void;
  onAdjust: (g: GameItem, seat: number, delta: number) => void;
  /** The controls of the one that is on. */
  children: ComponentChildren;
}) {
  const { show, control, game, here } = props;
  const p = progressOf(control, game);
  const index = here && "index" in p ? p.index : -1;
  return (
    <section class={`doc-prova ${here ? "on" : ""}`}>
      <div class="row">
        <h3 class="grow">
          {props.number}. {game.title || GAME_LABEL[game.type]}
        </h3>
        <OnScreen here={here} live={props.live} onGo={props.onGo} />
      </div>
      {/* The controls are always the same element, put in place by `order`. */}
      <div class="doc-items">
        {game.items.map((item, i) => {
          if (i === index) return null;
          return (
            <div class="doc-row" key={item.id} style={{ order: 2 * i }}>
              <button
                class="doc-text"
                title="Posa-la a la pantalla"
                onClick={() => props.onPick(i)}
              >
                <b>{i + 1}</b>
                {"seat" in item && <em>{show.players[item.seat]}</em>}
                <span>
                  {"word" in item ? (
                    <>
                      <strong>{item.word}</strong> — {item.definition}
                    </>
                  ) : "quote" in item ? (
                    <>
                      “{item.quote}” —{" "}
                      <strong>
                        {item.options[item.correct]?.label ?? "?"}
                      </strong>
                    </>
                  ) : (
                    <>
                      <strong>{item.title}</strong> — {item.artist}{" "}
                      <small>
                        {item.seconds === 1
                          ? "1 segon"
                          : `${item.seconds} segons`}
                      </small>
                    </>
                  )}
                </span>
              </button>
              {game.type === "song" ? (
                <SongButtons
                  show={show}
                  control={control}
                  setProgress={props.setProgress}
                  game={game}
                  index={i}
                />
              ) : (
                <RuleButtons
                  control={control}
                  setProgress={props.setProgress}
                  game={game}
                  index={i}
                />
              )}
            </div>
          );
        })}
        {here && (
          <div class="doc-live doc-here" style={{ order: 2 * index }}>
            {props.children}
          </div>
        )}
      </div>
      <HandCorrection
        show={show}
        control={control}
        game={game}
        onAdjust={props.onAdjust}
      />
    </section>
  );
}

/**
 * A prova with every question ruled where it is written, in any order: none
 * is "on", so nothing opens and no button moves. For the light big screen,
 * which shows none of them.
 */
export function FlatProva(props: {
  show: Show;
  control: Control;
  game: Asked;
  number: number;
  setProgress: <P extends GameProgress>(g: GameItem, fn: (p: P) => P) => void;
  onAdjust: (g: GameItem, seat: number, delta: number) => void;
  /** Put a question to the public. Missing while they are out. */
  onAsk?: (spec: AskSpec) => void;
  /** There is one put to them already. */
  asking: boolean;
  wildcardsLeft: [number, number];
}) {
  const { show, control, game } = props;
  return (
    <section class="doc-prova">
      <h3>
        {props.number}. {game.title || GAME_LABEL[game.type]}
      </h3>
      <div class="doc-items">
        {game.items.map((item, i) => (
          <div class="doc-row flat" key={item.id}>
            <div class="doc-text">
              <b>{i + 1}</b>
              {"seat" in item && <em>{show.players[item.seat]}</em>}
              <Question item={item} />
            </div>
            {props.onAsk && (
              <span class="doc-ask">
                {("seat" in item ? [item.seat] : [0, 1]).map((s) => (
                  <button
                    key={s}
                    class="sm wild"
                    disabled={props.asking || props.wildcardsLeft[s] <= 0}
                    title={`Comodí del públic · ${show.players[s]} (${props.wildcardsLeft[s]})`}
                    aria-label={`Comodí del públic de ${show.players[s]}: pregunta ${i + 1}`}
                    onClick={() => props.onAsk!(askFor(game, i, s))}
                  >
                    👥{"seat" in item ? "" : ` ${show.players[s]}`}
                  </button>
                ))}
              </span>
            )}
            {game.type === "song" ? (
              <SongButtons
                show={show}
                control={control}
                setProgress={props.setProgress}
                game={game}
                index={i}
              />
            ) : (
              <RuleButtons
                control={control}
                setProgress={props.setProgress}
                game={game}
                index={i}
              />
            )}
          </div>
        ))}
      </div>
      <HandCorrection
        show={show}
        control={control}
        game={game}
        onAdjust={props.onAdjust}
      />
    </section>
  );
}

/** All there is to know about a question, for whoever reads it out. */
function Question(props: { item: Asked["items"][number] }) {
  const { item } = props;
  if ("word" in item)
    return (
      <span>
        <strong>{item.word}</strong> — {item.definition}
      </span>
    );
  if ("quote" in item)
    return (
      <span>
        “{item.quote}”
        <br />
        {item.options.map((o, i) => (
          <span key={i}>
            {i > 0 && " o "}
            {i === item.correct ? <strong>{o.label} ✓</strong> : o.label}
            {i === item.correct && o.note && <small> ({o.note})</small>}
          </span>
        ))}
        {item.correct < 0 && (
          <span class="error"> · Falta marcar la bona a Preparació</span>
        )}
      </span>
    );
  const also = [item.titleAlso, item.artistAlso].filter((s) => s?.trim());
  return (
    <span>
      <small>
        {item.seconds === 1 ? "1 segon" : `${item.seconds} segons`} ·{" "}
      </small>
      <strong>{item.title}</strong> — {item.artist || "?"}{" "}
      {item.year && `(${item.year})`}
      {also.length > 0 && <small> · També val: {also.join(" · ")}</small>}
      {item.blurb && (
        <>
          <br />
          <small>{item.blurb}</small>
        </>
      )}
    </span>
  );
}
