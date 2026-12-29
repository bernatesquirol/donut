import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { maxPoints } from "../show/stage";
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
import { useKeys } from "./Controllers";
import {
  HandCorrection,
  RuleButtons,
  SongButtons,
  type Asked,
} from "./Scoreboard";
import { ReadOut } from "./TextBlocks";

/** A place in the programme: something the big screen can be showing. */
export interface Stop {
  scene: SceneKind;
  /**
   * Which item of the running order, -1 for what is around it. The logo comes
   * more than once: it has the step of the item it comes before.
   */
  step: number;
  label: string;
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
  stop.scene === control.scene && (stop.step < 0 || stop.step === control.step);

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
    ArrowDown: () => props.onMove(1),
    " ": () => props.onMove(1),
    ArrowUp: () => props.onMove(-1),
    v: () => props.onReveal?.(),
  });
  return null;
}

/**
 * A prova, written out: what to read, every question with its answer, and the
 * controls opened under the question that is on the big screen.
 */
export function Prova(props: {
  show: Show;
  control: Control;
  game: Asked;
  /** Its place among the proves, from 1. */
  number: number;
  here: boolean;
  live: boolean;
  /** Every question, not just the one that is on. */
  open: boolean;
  /** Its texts are all there, not only the one it is time for. */
  texts: { intro: boolean; outro: boolean };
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
  const max = maxPoints(game);
  return (
    <section class={`doc-prova ${here ? "on" : ""}`}>
      <div class="row">
        <h3 class="grow">
          {props.number}. {game.title || GAME_LABEL[game.type]}{" "}
          <span class="muted">
            {max[0] === max[1]
              ? `màxim ${max[0]} punts per persona`
              : `màxim ${max.join(" i ")} punts`}
          </span>
        </h3>
        <OnScreen here={here} live={props.live} onGo={props.onGo} />
      </div>
      <ReadOut game={game} place="intro" open={props.texts.intro} />
      {/* The controls are always the same element, put in place by `order`. */}
      <div class="doc-items">
        {props.open &&
          game.items.map((item, i) => {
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
      {props.open && (
        <HandCorrection
          show={show}
          control={control}
          game={game}
          onAdjust={props.onAdjust}
        />
      )}
      <ReadOut game={game} place="outro" open={props.texts.outro} />
    </section>
  );
}
