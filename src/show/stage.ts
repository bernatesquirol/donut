import {
  GAME_LABEL,
  gamesOf,
  isGame,
  progressOf,
  type Control,
  type GameItem,
  type Mark,
  type Show,
  type Stage,
  type StageGame,
} from "./types";
import { turnOf } from "./turn";
import { publicName } from "./words";

/**
 * Points per seat that a game has produced, from what the admin ruled plus
 * any hand correction. Derived every time rather than stored, so undoing a
 * ruling can never leave a stale score behind.
 */
export function gamePoints(game: GameItem, control: Control): [number, number] {
  const p = progressOf(control, game);
  const pts: [number, number] = [0, 0];

  if (game.type === "spelling" && p.type === "spelling") {
    game.items.forEach((item, i) => {
      if (p.marks[i] === "correct") pts[item.seat] += game.points;
    });
  } else if (game.type === "song" && p.type === "song") {
    for (const r of p.results) {
      if (!r || r.seat < 0 || !r.title) continue;
      pts[r.seat] += game.points + (r.artist ? game.artistPoints : 0);
    }
  } else if (game.type === "quote" && p.type === "quote") {
    game.items.forEach((item, i) => {
      if (p.chosen[i] >= 0 && p.chosen[i] === item.correct)
        pts[item.seat] += game.points;
    });
  } else if (game.type === "donut" && p.type === "donut") {
    pts[0] += p.correct[0] * game.points;
    pts[1] += p.correct[1] * game.points;
  }

  const adj = control.adjust[game.id] ?? [0, 0];
  return [pts[0] + adj[0], pts[1] + adj[1]];
}

export function totals(show: Show, control: Control): [number, number] {
  const t: [number, number] = [0, 0];
  for (const g of gamesOf(show)) {
    const [a, b] = gamePoints(g, control);
    t[0] += a;
    t[1] += b;
  }
  return t;
}

/** Per seat, a mark for each question that seat has been asked. */
function marksOf(game: GameItem, control: Control): [Mark[], Mark[]] {
  const p = progressOf(control, game);
  const out: [Mark[], Mark[]] = [[], []];
  if (game.type === "spelling" && p.type === "spelling") {
    game.items.forEach((it, i) => out[it.seat].push(p.marks[i] ?? "open"));
  } else if (game.type === "quote" && p.type === "quote") {
    game.items.forEach((it, i) => {
      const c = p.chosen[i];
      out[it.seat].push(
        c < 0 ? "open" : c === it.correct ? "correct" : "wrong",
      );
    });
  }
  return out;
}

function stageGame(game: GameItem, control: Control): StageGame {
  const turn = turnOf(game, control);
  const base: StageGame = {
    kind: game.type,
    title: game.title || GAME_LABEL[game.type],
    heading: "",
    seat: -1,
    text: "",
    options: [],
    playing: false,
    buzzed: -1,
    marks: marksOf(game, control),
    reveal: null,
    room: "",
    turn: turn && { endsAt: turn.endsAt, left: turn.left },
  };
  const p = progressOf(control, game);

  if (game.type === "spelling" && p.type === "spelling") {
    const item = game.items[p.index];
    if (!item) return { ...base, heading: "FI DE LA PROVA" };
    return {
      ...base,
      heading: `PARAULA ${p.index + 1} DE ${game.items.length}`,
      seat: item.seat,
      text: item.definition,
      reveal: p.revealed
        ? {
            answer: item.word,
            detail: "",
            blurb: "",
            result: p.marks[p.index] ?? "open",
            correct: -1,
            chosen: -1,
          }
        : null,
    };
  }

  if (game.type === "song" && p.type === "song") {
    const item = game.items[p.index];
    if (!item) return { ...base, heading: "FI DE LA PROVA" };
    const phases = [...new Set(game.items.map((s) => s.seconds))];
    const phase = phases.indexOf(item.seconds);
    const inPhase = game.items.filter((s) => s.seconds === item.seconds);
    const r = p.results[p.index];
    return {
      ...base,
      heading: `FASE ${phase + 1} · ${item.seconds} SEGON${item.seconds === 1 ? "" : "S"} · CANÇÓ ${
        inPhase.indexOf(item) + 1
      } DE ${inPhase.length}`,
      seat: p.buzzed,
      buzzed: p.buzzed,
      playing: p.playing,
      reveal: p.revealed
        ? {
            answer: item.title,
            detail: [item.artist, item.year].filter(Boolean).join(" · "),
            blurb: item.blurb,
            result: !r || r.seat < 0 ? "wrong" : r.title ? "correct" : "wrong",
            correct: -1,
            chosen: r?.seat ?? -1,
          }
        : null,
    };
  }

  if (game.type === "quote" && p.type === "quote") {
    const item = game.items[p.index];
    if (!item) return { ...base, heading: "FI DE LA PROVA" };
    const chosen = p.chosen[p.index] ?? -1;
    const right = item.options[item.correct];
    return {
      ...base,
      heading: `FRASE ${p.index + 1} DE ${game.items.length}`,
      seat: item.seat,
      text: item.quote,
      options: item.options.map((o) => publicName(o.label)),
      reveal: p.revealed
        ? {
            answer: publicName(right?.label ?? ""),
            // The note is for the host to tell, or not: see QuoteControl.
            detail: "",
            blurb: "",
            result:
              chosen < 0
                ? "open"
                : chosen === item.correct
                  ? "correct"
                  : "wrong",
            correct: item.correct,
            chosen,
          }
        : null,
    };
  }

  if (game.type === "donut" && p.type === "donut") {
    return { ...base, heading: "", room: p.room };
  }
  return base;
}

/** What the big screen and the phones get. Never an unrevealed answer. */
export function stageOf(show: Show, control: Control, rev: number): Stage {
  const t = totals(show, control);
  const item = show.order[control.step];
  const game =
    control.scene === "game" && isGame(item) ? stageGame(item, control) : null;
  const ask = control.ask;

  return {
    rev,
    showId: show.id,
    title: show.title,
    scene: control.scene,
    swapSides: !!show.settings.swapSides,
    players: show.players.map((name, i) => ({
      name,
      total: t[i],
      wildcardsUsed: control.wildcards[i] ?? 0,
    })),
    game,
    breakLabel:
      control.scene === "break" && item?.type === "break" ? item.label : "",
    table: gamesOf(show).map((g) => ({
      title: g.title || GAME_LABEL[g.type],
      points: gamePoints(g, control),
    })),
    winner: t[0] === t[1] ? 2 : t[0] > t[1] ? 0 : 1,
    winnerRevealed: control.winnerRevealed,
    publicWinnerRevealed: !!control.publicWinnerRevealed,
    ask: ask
      ? {
          id: ask.id,
          kind: ask.kind,
          seat: ask.seat,
          heading: ask.heading,
          prompt: ask.prompt,
          options: ask.options,
          phase: ask.phase,
          endsAt: ask.endsAt ?? 0,
          votes: ask.phase === "votes" ? (ask.votes ?? null) : null,
          result: ask.phase === "revealed" ? ask.result : null,
        }
      : null,
  };
}
