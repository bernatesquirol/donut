import type { GameItem, GameProgress } from "./types";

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

/** A question and the ruling it has just got, or lost. */
export interface NewRuling {
  /** Its place in the prova. */
  index: number;
  ruling: Ruling | null;
}

/** What this change ruled, or null if it was not a ruling. */
export function newRuling(
  game: GameItem,
  before: GameProgress,
  after: GameProgress,
): NewRuling | null {
  if (game.type === "donut") return null;
  for (let index = 0; index < game.items.length; index++) {
    const ruling = rulingOf(game, after, index);
    if (ruling !== rulingOf(game, before, index)) return { index, ruling };
  }
  return null;
}
