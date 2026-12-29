import { gamePoints, maxPoints, totals } from "../show/stage";
import {
  GAME_LABEL,
  isGame,
  progressOf,
  type Control,
  type GameItem,
  type GameProgress,
  type QuoteGame,
  type Show,
  type SongGame,
  type SongProgress,
  type SongResult,
  type SpellingGame,
} from "../show/types";
import { WildcardIcon } from "../ui/WildcardIcon";

/** Marks a contestant's phone call as made, or takes it back. */
export function CallButton(props: { spent: boolean; onClick: () => void }) {
  return (
    <button
      title={
        props.spent
          ? "Trucada gastada — clica per tornar-la"
          : "Comodí de la trucada — clica quan la faci"
      }
      onClick={props.onClick}
    >
      <WildcardIcon kind="phone" spent={props.spent} />
    </button>
  );
}

type Set = <P extends GameProgress>(g: GameItem, fn: (p: P) => P) => void;

/** The proves with questions; the donut has its own panels. */
export type Asked = Exclude<GameItem, { type: "donut" }>;

/** The points so far, in a small box at the side. */
export function Totals(props: {
  show: Show;
  control: Control;
  /** Whether every question of every prova is listed below. */
  open: boolean;
  onToggle: () => void;
  onPhoned: (seat: number) => void;
}) {
  const { show, control, open } = props;
  const games = show.order
    .filter(isGame)
    .filter((g): g is Asked => g.type !== "donut");
  const all = totals(show, control);
  const sum = (of: (g: GameItem) => [number, number], seat: number) =>
    games.reduce((n, g) => n + of(g)[seat], 0);
  const hasDonut = show.order.some((i) => i.type === "donut");

  return (
    <>
      <table class="totals">
        <thead>
          <tr>
            <th />
            {[0, 1].map((s) => (
              <th key={s} title={show.players[s]}>
                {show.players[s]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr class="totals-sum">
            <th>Punts</th>
            {[0, 1].map((s) => (
              <td key={s}>
                <b>{sum((g) => gamePoints(g, control), s)}</b>
                <small>/{sum(maxPoints, s)}</small>
              </td>
            ))}
          </tr>
          {games.map((g) => (
            <tr key={g.id}>
              <th>{g.title || GAME_LABEL[g.type]}</th>
              {[0, 1].map((s) => (
                <td key={s}>
                  <b>{gamePoints(g, control)[s]}</b>/{maxPoints(g)[s]}
                </td>
              ))}
            </tr>
          ))}
          {hasDonut && (
            <tr>
              <th>Amb el Donut</th>
              {[0, 1].map((s) => (
                <td key={s}>
                  <b>{all[s]}</b>
                </td>
              ))}
            </tr>
          )}
          <tr>
            <th>Trucada</th>
            {[0, 1].map((s) => (
              <td key={s}>
                <div class="wild-dashes">
                  <CallButton
                    spent={!!control.phoned?.[s]}
                    onClick={() => props.onPhoned(s)}
                  />
                </div>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <button class="sm" onClick={props.onToggle}>
        {open ? "AMAGA EL DETALL" : "MOSTRA EL DETALL"}
      </button>
    </>
  );
}

export function HandCorrection(props: {
  show: Show;
  control: Control;
  game: GameItem;
  /** By hand, for what no question explains. */
  onAdjust: (g: GameItem, seat: number, delta: number) => void;
}) {
  const { show, control, game: g } = props;
  return (
    <div class="row score-hand">
      <span class="muted">Correcció a mà:</span>
      {[0, 1].map((s) => (
        <span key={s} class="nowrap">
          {show.players[s]}
          <button class="xs" onClick={() => props.onAdjust(g, s, -1)}>
            −
          </button>
          <b>{control.adjust[g.id]?.[s] ?? 0}</b>
          <button class="xs" onClick={() => props.onAdjust(g, s, 1)}>
            +
          </button>
        </span>
      ))}
    </div>
  );
}

/**
 * Right or wrong for one question, whatever is on the big screen. The same
 * button again takes it back.
 */
export function RuleButtons(props: {
  control: Control;
  setProgress: Set;
  game: SpellingGame | QuoteGame;
  index: number;
}) {
  const { control, game, index: i, setProgress } = props;
  const p = progressOf(control, game);
  const item = game.items[i];
  const markAt = (): boolean | null => {
    if (p.type === "spelling") {
      const m = p.marks[i];
      return m === "open" ? null : m === "correct";
    }
    if (p.type === "quote" && game.type === "quote")
      return p.chosen[i] < 0 ? null : p.chosen[i] === game.items[i].correct;
    return null;
  };

  function rule(right: boolean): void {
    const value = markAt() === right ? null : right;
    setProgress<GameProgress>(game, (q) => {
      // The one on the table shows its answer, as when it is ruled there.
      const revealed = "revealed" in q && (q.revealed || value !== null);
      const here = "index" in q && q.index === i;
      const also = here ? { revealed } : {};
      const put = <T,>(list: T[], v: T) =>
        list.map((x, k) => (k === i ? v : x));
      if (q.type === "spelling") {
        const mark =
          value === null ? "open" : value ? "correct" : ("wrong" as const);
        return { ...q, ...also, marks: put(q.marks, mark) };
      }
      if (q.type === "quote" && game.type === "quote") {
        const { correct } = game.items[i];
        const chosen = value === null ? -1 : value ? correct : 1 - correct;
        return { ...q, ...also, chosen: put(q.chosen, chosen) };
      }
      return q;
    });
  }

  const mark = markAt();
  const unknown = "correct" in item && item.correct < 0;
  const text = "word" in item ? item.word : item.quote;
  const why = unknown ? "No té resposta bona (Preparació)" : "";
  return (
    <span class="doc-rule">
      <button
        class={`sm ${mark === true ? "sel-ok" : ""}`}
        disabled={unknown}
        title={why || "Correcte"}
        aria-label={`Correcte: ${text}`}
        onClick={() => rule(true)}
      >
        ✓
      </button>
      <button
        class={`sm ${mark === false ? "sel-bad" : ""}`}
        disabled={unknown}
        title={why || "Incorrecte"}
        aria-label={`Incorrecte: ${text}`}
        onClick={() => rule(false)}
      >
        ✕
      </button>
    </span>
  );
}

/**
 * One song's points, for each contestant: nothing, the title, the artist or
 * both. What one gets does not change the other's.
 */
export function SongButtons(props: {
  show: Show;
  control: Control;
  setProgress: Set;
  game: SongGame;
  index: number;
}) {
  const { show, control, game, index: i, setProgress } = props;
  const p = progressOf(control, game);
  if (p.type !== "song") return null;

  const result = p.results[i];
  const none = (r: SongResult, seat: number) =>
    !r.title[seat] && !r.artist[seat];

  function rule(change: (r: SongResult) => SongResult | null): void {
    setProgress<SongProgress>(game, (q) => {
      const was = q.results[i];
      const next = change(
        was ?? { title: [false, false], artist: [false, false] },
      );
      return {
        ...q,
        results: q.results.map((r, k) => (k === i ? next : r)),
        // The one on the table shows its answer.
        revealed: q.revealed || (q.index === i && !!next),
      };
    });
  }
  const put = (pair: [boolean, boolean], seat: number, on: boolean) =>
    pair.map((v, s) => (s === seat ? on : v)) as [boolean, boolean];

  const toggle = (what: "title" | "artist", seat: number) =>
    rule((r) => ({ ...r, [what]: put(r[what], seat, !r[what][seat]) }));
  /** Nothing for this one. Again, with nothing for the other: not ruled yet. */
  const zero = (seat: number) =>
    rule((r) =>
      result && none(r, 0) && none(r, 1)
        ? null
        : {
            title: put(r.title, seat, false),
            artist: put(r.artist, seat, false),
          },
    );

  return (
    <span class="doc-song">
      {[0, 1].map((s) => (
        <span key={s} class="nowrap" aria-label={show.players[s]}>
          <small>{show.players[s]}</small>
          <button
            class={`sm ${result && none(result, s) ? "sel-zero" : ""}`}
            onClick={() => zero(s)}
          >
            ✕ 0
          </button>
          <button
            class={`sm ${result?.title[s] ? "sel-ok" : ""}`}
            aria-pressed={!!result?.title[s]}
            onClick={() => toggle("title", s)}
          >
            CANÇÓ · {game.points}
          </button>
          <button
            class={`sm ${result?.artist[s] ? "sel-more" : ""}`}
            aria-pressed={!!result?.artist[s]}
            onClick={() => toggle("artist", s)}
          >
            ARTISTA · {game.artistPoints}
          </button>
        </span>
      ))}
    </span>
  );
}
