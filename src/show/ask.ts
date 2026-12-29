import { paths } from "./db";
import { answerKey, autoVerdict, verdict } from "./judge";
import type {
  Answer,
  AskResult,
  AskVotes,
  Player,
  PublicAsk,
  Show,
} from "./types";

/**
 * A question put to the public, from the admin's side: grouping what came
 * in, the result the big screen shows, and the points.
 */

export interface AnswerGroup {
  key: string;
  /** How it is shown: the first spelling someone used. */
  text: string;
  artist: string;
  option: number;
  count: number;
  /** After overrides. */
  correct: boolean;
  artistOk: boolean;
  /** What the machine thought, so the admin can see what they changed. */
  autoCorrect: boolean;
  autoArtist: boolean;
}

export function groupAnswers(
  ask: PublicAsk,
  answers: Record<string, Answer>,
): AnswerGroup[] {
  const groups = new Map<string, AnswerGroup>();
  for (const a of Object.values(answers ?? {})) {
    const key = answerKey(ask.kind, a);
    const g = groups.get(key);
    if (g) {
      g.count++;
      continue;
    }
    const v = verdict(ask, a);
    const auto = autoVerdict(ask, a);
    groups.set(key, {
      key,
      text: ask.kind === "quote" ? (ask.options[a.option] ?? "—") : a.text,
      artist: a.artist ?? "",
      option: a.option,
      count: 1,
      correct: v.correct,
      artistOk: v.artist,
      autoCorrect: auto.correct,
      autoArtist: auto.artist,
    });
  }
  return [...groups.values()].sort((x, y) => y.count - x.count);
}

function groupText(ask: PublicAsk, g: AnswerGroup): string {
  return ask.kind === "song"
    ? [g.text, g.artist].filter(Boolean).join(" — ")
    : g.text;
}

function tallyOf(ask: PublicAsk, list: Answer[]): number[] {
  return ask.options.map((_, i) => list.filter((a) => a.option === i).length);
}

/** For the big screen before the contestant answers: counts and no verdicts. */
export function votesOf(
  ask: PublicAsk,
  answers: Record<string, Answer>,
): AskVotes {
  const list = Object.values(answers ?? {});
  return {
    total: list.length,
    tally: tallyOf(ask, list),
    top: groupAnswers(ask, answers)
      .slice(0, 8)
      .map((g) => ({ text: groupText(ask, g), count: g.count })),
  };
}

export function resultOf(
  ask: PublicAsk,
  answers: Record<string, Answer>,
): AskResult {
  const list = Object.values(answers ?? {});
  const groups = groupAnswers(ask, answers);
  return {
    answer:
      ask.kind === "quote"
        ? (ask.options[ask.expected.option] ?? "")
        : ask.expected.text,
    detail: ask.kind === "song" ? ask.expected.artist : "",
    total: list.length,
    correct: list.filter((a) => verdict(ask, a).correct).length,
    tally: tallyOf(ask, list),
    top: groups.slice(0, 6).map((g) => ({
      text: groupText(ask, g),
      count: g.count,
      correct: g.correct,
    })),
  };
}

/**
 * The multi-path write that hands out the points: each answer is stamped
 * with its verdict, and each player moves by the difference with what that
 * answer had already given them. So it can run again after a verdict changes,
 * and running it twice gives nothing twice.
 */
export function scoringWrites(
  show: Show,
  code: string,
  ask: PublicAsk,
  answers: Record<string, Answer>,
  players: Record<string, Player>,
): Record<string, unknown> {
  const per = show.settings.publicPoints;
  const writes: Record<string, unknown> = {};
  for (const [pid, a] of Object.entries(answers ?? {})) {
    const v = verdict(ask, a);
    const points = v.correct ? per + (v.artist ? per : 0) : 0;
    writes[`${paths.answer(code, ask.id, pid)}/correct`] = v.correct;
    writes[`${paths.answer(code, ask.id, pid)}/points`] = points;
    const player = players?.[pid];
    const delta = points - (a.points ?? 0);
    if (delta && player) {
      writes[`${paths.player(code, pid)}/points`] =
        (player.points ?? 0) + delta;
    }
  }
  return writes;
}

/**
 * Who changed places with the points these answers gave: 1 up, -1 down, and
 * nobody else. Answers carry points only once they are revealed, so before
 * that nobody has moved.
 */
export function moves(
  players: Record<string, Player>,
  answers: Record<string, Answer>,
): Map<string, 1 | -1> {
  const before = Object.fromEntries(
    Object.entries(players).map(([id, p]) => [
      id,
      { ...p, points: (p.points ?? 0) - (answers[id]?.points ?? 0) },
    ]),
  );
  const was = new Map(
    leaderboard(before, Infinity).map((p, place) => [p.id, place]),
  );
  const moved = new Map<string, 1 | -1>();
  leaderboard(players, Infinity).forEach((p, place) => {
    const old = was.get(p.id)!;
    if (place !== old) moved.set(p.id, place < old ? 1 : -1);
  });
  return moved;
}

/**
 * Everyone who shares the top score: one, several in a tie, or nobody while
 * there are no points. Arriving first breaks no tie here.
 */
export function publicWinners(players: Record<string, Player> | null) {
  const all = leaderboard(players, Infinity);
  const top = all[0]?.points ?? 0;
  return top > 0 ? all.filter((p) => p.points === top) : [];
}

export function leaderboard(players: Record<string, Player> | null, n = 10) {
  return Object.entries(players ?? {})
    .map(([id, p]) => ({
      id,
      name: p.name,
      points: p.points ?? 0,
      joinedAt: p.joinedAt ?? 0,
    }))
    .sort((a, b) => b.points - a.points || a.joinedAt - b.joinedAt)
    .slice(0, n);
}
