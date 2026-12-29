import {
  progressOf,
  TURN_SECONDS,
  type Control,
  type GameItem,
  type GameProgress,
  type TurnClock,
} from "./types";

/** Seconds a contestant has to answer in this prova, 0 for no limit. */
export function turnSecondsOf(game: GameItem): number {
  // The donut has its own clocks, and a song is for whoever says it first.
  if (game.type === "donut" || game.type === "song") return 0;
  return game.turnSeconds ?? TURN_SECONDS[game.type];
}

/**
 * What a clock is for: this question. Empty when nobody has to answer. A clock whose key is no longer this one
 * belongs to a question that has gone, so moving on needs no clean-up.
 */
export function turnKey(game: GameItem, control: Control): string {
  const p = progressOf(control, game);
  if (!turnSecondsOf(game) || p.type === "donut") return "";
  if (game.type === "donut") return "";
  const item = game.items[p.index];
  return item ? `${game.id}/${item.id}` : "";
}

/** The clock of the question on the table, if it has been started. */
export function turnOf(game: GameItem, control: Control): TurnClock | null {
  const turn = control.turn;
  return turn && turn.key === turnKey(game, control) ? turn : null;
}

export type Ruling = "correct" | "wrong";

function rulingOf(game: GameItem, p: GameProgress, i: number): Ruling | null {
  if (p.type === "spelling") {
    const m = p.marks[i];
    return m === "correct" || m === "wrong" ? m : null;
  }
  if (p.type === "quote" && game.type === "quote") {
    const right = game.items[i]?.correct ?? -1;
    if (right < 0 || (p.chosen[i] ?? -1) < 0) return null;
    return p.chosen[i] === right ? "correct" : "wrong";
  }
  if (p.type === "song") {
    const r = p.results[i];
    if (!r) return null;
    return [...r.title, ...r.artist].includes(true) ? "correct" : "wrong";
  }
  return null;
}

/** The ruling the admin has just made, or null if this change was not one. */
export function newRuling(
  game: GameItem,
  before: GameProgress,
  after: GameProgress,
): Ruling | null {
  if (after.type === "donut") return null;
  const now = rulingOf(game, after, after.index);
  return now === rulingOf(game, before, after.index) ? null : now;
}
