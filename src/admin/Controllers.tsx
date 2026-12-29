import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import {
  asksPublic,
  GAME_LABEL,
  type AskExpected,
  type AskKind,
  type GameItem,
  type GameProgress,
  type QuoteGame,
  type QuoteProgress,
  type Show,
  type SongGame,
  type SongProgress,
  type SpellingGame,
  type SpellingProgress,
} from "../show/types";
import { publicName } from "../show/words";

export interface AskSpec {
  kind: AskKind;
  seat: number;
  heading: string;
  prompt: string;
  options: string[];
  expected: AskExpected;
  /** What it is about: the item, or the donut's letter. */
  question: string;
  /** Spend the contestant's public wildcard. Not for the donut's own rule. */
  wildcard: boolean;
  /** Seconds to answer, when the prova says. */
  seconds?: number;
}

/** A question of a prova, put to the public by whoever is in `seat`. */
export function askFor(
  game: Exclude<GameItem, { type: "donut" }>,
  index: number,
  seat: number,
): AskSpec {
  const common = {
    seat,
    question: game.items[index].id,
    wildcard: true,
    seconds: game.askSeconds,
  };
  if (game.type === "spelling") {
    const item = game.items[index];
    return {
      ...common,
      kind: "spell",
      heading: `PICALLETRES · PARAULA ${index + 1}`,
      prompt: item.definition,
      options: [],
      expected: { text: item.word, artist: "", option: -1 },
    };
  }
  if (game.type === "song") {
    const item = game.items[index];
    return {
      ...common,
      kind: "song",
      heading: `ENDEVINA LA CANÇÓ · CANÇÓ ${index + 1}`,
      prompt: "Quina cançó és? Títol i artista.",
      options: [],
      expected: {
        text: item.title,
        textAlso: item.titleAlso,
        artist: item.artist,
        artistAlso: item.artistAlso,
        option: -1,
      },
    };
  }
  const item = game.items[index];
  return {
    ...common,
    kind: "quote",
    heading: `QUI HO HA DIT? · FRASE ${index + 1}`,
    prompt: item.quote,
    options: item.options.map((o) => publicName(o.label)),
    expected: {
      text: publicName(item.options[item.correct]?.label ?? ""),
      artist: "",
      option: item.correct,
    },
  };
}

interface Common<G, P extends GameProgress> {
  show: Show;
  game: G;
  progress: P;
  setProgress: (fn: (p: P) => P) => void;
  openAsk: (spec: AskSpec) => void;
  /** A public question is already on screen. */
  asking: boolean;
  /** Public wildcards each seat still has. */
  wildcardsLeft: [number, number];
  /** Past the last question, or back from the first: along the programme. */
  onLeave?: (delta: 1 | -1) => void;
  /** What comes after this prova. */
  nextLabel: string;
  children?: ComponentChildren;
}

/** After the last question, before the next prova. */
function End(props: {
  text: string;
  back: string;
  nextLabel: string;
  onBack: () => void;
  onLeave?: (delta: 1 | -1) => void;
}) {
  return (
    <>
      <div class="ctl-big">{props.text}</div>
      <div class="row">
        <button onClick={props.onBack}>{props.back}</button>
        {props.onLeave && (
          <button class="primary" onClick={() => props.onLeave!(1)}>
            {props.nextLabel} <kbd>ESPAI</kbd>
          </button>
        )}
      </div>
    </>
  );
}

/** The same two for every prova, and for the donut. */
const rulingKeys = (right: () => void, wrong: () => void) => ({
  c: right,
  Enter: right,
  x: wrong,
  Backspace: wrong,
});

/** One past the last question is the end of the prova, still in it. */
const leaves = (index: number, delta: number, count: number): boolean =>
  index + delta < 0 || index + delta > count;

const stepKeys = (go: (delta: 1 | -1) => void) => ({
  n: () => go(1),
  " ": () => go(1),
});

/** Keys for a controller, ignored while typing in a field. */
export function useKeys(map: Record<string, () => void>): void {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT")
      )
        return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const run = latest.current[e.key] ?? latest.current[e.key.toLowerCase()];
      if (!run) return;
      e.preventDefault();
      if (e.repeat) return;
      run();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function WildcardButtons(props: {
  players: [string, string];
  wildcardsLeft: [number, number];
  asking: boolean;
  only?: number;
  /** This prova does not ask the public: no buttons, no key. */
  off: boolean;
  onAsk: (seat: number) => void;
}) {
  const { only, asking, wildcardsLeft, onAsk } = props;
  useKeys({
    k: () => {
      if (props.off || only === undefined || asking) return;
      if (wildcardsLeft[only] > 0) onAsk(only);
    },
  });
  if (props.off) return null;
  return (
    <div class="row wild-row">
      {[0, 1].map((s) =>
        props.only !== undefined && props.only !== s ? null : (
          <button
            key={s}
            class="wild"
            disabled={props.asking || props.wildcardsLeft[s] <= 0}
            onClick={() => props.onAsk(s)}
            title={props.wildcardsLeft[s] > 0 ? "" : "Ja els ha gastat tots"}
          >
            👥 Comodí del públic · {props.players[s]} ({props.wildcardsLeft[s]}){" "}
            {props.only !== undefined && <kbd>K</kbd>}
          </button>
        ),
      )}
    </div>
  );
}

// --- Picalletres -------------------------------------------------------------

export function SpellingControl(props: Common<SpellingGame, SpellingProgress>) {
  const { game, progress: p, setProgress, show } = props;
  /** The light screen never shows the word, so there is nothing to show. */
  const light = !!show.settings.lightScreen;
  const item = game.items[p.index];

  const mark = (m: "correct" | "wrong" | "open") =>
    setProgress((q) => ({
      ...q,
      marks: q.marks.map((x, i) => (i === q.index ? m : x)),
      revealed: m !== "open" || q.revealed,
    }));
  const go = (delta: 1 | -1) => {
    if (leaves(p.index, delta, game.items.length))
      return props.onLeave?.(delta);
    setProgress((q) => ({ ...q, index: q.index + delta, revealed: false }));
  };

  useKeys({
    ...rulingKeys(
      () => mark("correct"),
      () => mark("wrong"),
    ),
    ...stepKeys(go),
    v: () => !light && setProgress((q) => ({ ...q, revealed: !q.revealed })),
  });

  if (!item) {
    return (
      <div class="ctl">
        <End
          text={`Fi: ${game.title || GAME_LABEL[game.type]}`}
          back="Torna a l'última paraula"
          nextLabel={props.nextLabel}
          onBack={() => go(-1)}
          onLeave={props.onLeave}
        />
      </div>
    );
  }

  return (
    <div class="ctl">
      <div class="ctl-kicker">
        PARAULA {p.index + 1} DE {game.items.length} · {show.players[item.seat]}
      </div>
      <div class="row">
        <button class="good" onClick={() => mark("correct")}>
          ✓ Correcte <kbd>C</kbd>
        </button>
        <button class="bad" onClick={() => mark("wrong")}>
          ✗ Incorrecte <kbd>X</kbd>
        </button>
        {!light && (
          <>
            <button onClick={() => mark("open")}>Desmarca</button>
            <button
              onClick={() =>
                setProgress((q) => ({ ...q, revealed: !q.revealed }))
              }
            >
              {p.revealed ? "Amaga la paraula" : "Mostra la paraula"}{" "}
              <kbd>V</kbd>
            </button>
          </>
        )}
      </div>
      <div class="ctl-big">{item.word}</div>
      <div class="ctl-text">{item.definition}</div>
      <div class={`ctl-state ${p.marks[p.index]}`}>
        {p.marks[p.index] === "correct"
          ? "✓ Correcte"
          : p.marks[p.index] === "wrong"
            ? "✗ Incorrecte"
            : "Sense marcar"}
        {p.revealed && !light ? " · paraula a la pantalla" : ""}
      </div>
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        off={!asksPublic(game)}
        only={item.seat}
        onAsk={(seat) => props.openAsk(askFor(game, p.index, seat))}
      />
    </div>
  );
}

// --- Endevina la cançó -------------------------------------------------------

export function SongControl(props: Common<SongGame, SongProgress>) {
  const { game, progress: p, setProgress, show } = props;
  const item = game.items[p.index];
  const go = (delta: 1 | -1) => {
    if (leaves(p.index, delta, game.items.length))
      return props.onLeave?.(delta);
    setProgress((q) => ({ ...q, index: q.index + delta, revealed: false }));
  };

  useKeys({
    ...stepKeys(go),
    v: () => setProgress((q) => ({ ...q, revealed: !q.revealed })),
  });

  if (!item) {
    return (
      <div class="ctl">
        <End
          text={`Fi: ${game.title || GAME_LABEL[game.type]}`}
          back="Torna a l'última cançó"
          nextLabel={props.nextLabel}
          onBack={() => go(-1)}
          onLeave={props.onLeave}
        />
      </div>
    );
  }

  const phases = [...new Set(game.items.map((s) => s.seconds))];

  return (
    <div class="ctl">
      <div class="ctl-kicker">
        FASE {phases.indexOf(item.seconds) + 1} · {item.seconds} s · CANÇÓ{" "}
        {p.index + 1} DE {game.items.length}
      </div>
      <div class="ctl-big">{item.title}</div>
      <div class="ctl-text">
        {item.artist} {item.year && `(${item.year})`}
      </div>
      {(item.titleAlso?.trim() || item.artistAlso?.trim()) && (
        <div class="muted">
          També val:{" "}
          {[item.titleAlso, item.artistAlso]
            .filter((s) => s?.trim())
            .join(" · ")}
        </div>
      )}
      <div class="ctl-small">{item.blurb}</div>

      {props.children}
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        off={!asksPublic(game)}
        onAsk={(seat) => props.openAsk(askFor(game, p.index, seat))}
      />
    </div>
  );
}

// --- Qui ho ha dit? ----------------------------------------------------------

export function QuoteControl(props: Common<QuoteGame, QuoteProgress>) {
  const { game, progress: p, setProgress, show } = props;
  const item = game.items[p.index];

  const choose = (o: number) =>
    setProgress((q) => ({
      ...q,
      chosen: q.chosen.map((c, i) => (i === q.index ? o : c)),
      revealed: o >= 0,
    }));
  const go = (delta: 1 | -1) => {
    if (leaves(p.index, delta, game.items.length))
      return props.onLeave?.(delta);
    setProgress((q) => ({ ...q, index: q.index + delta, revealed: false }));
  };

  const right = item?.correct ?? -1;
  useKeys({
    ...rulingKeys(
      () => right >= 0 && choose(right),
      () => right >= 0 && choose(1 - right),
    ),
    ...stepKeys(go),
    a: () => choose(0),
    b: () => choose(1),
  });

  if (!item) {
    return (
      <div class="ctl">
        <End
          text={`Fi: ${game.title || GAME_LABEL[game.type]}`}
          back="Torna a l'última frase"
          nextLabel={props.nextLabel}
          onBack={() => go(-1)}
          onLeave={props.onLeave}
        />
      </div>
    );
  }
  const chosen = p.chosen[p.index] ?? -1;

  return (
    <div class="ctl">
      <div class="ctl-kicker">
        FRASE {p.index + 1} DE {game.items.length} · {show.players[item.seat]}
      </div>
      <div class="ctl-text quote">“{item.quote}”</div>
      {item.correct < 0 && (
        <div class="error">
          Aquesta frase no té resposta bona marcada (Preparació).
        </div>
      )}
      <div class="row">
        {item.options.map((o, i) => (
          <button
            key={i}
            class={`option ${item.correct === i ? "right" : ""} ${chosen === i ? "on" : ""}`}
            onClick={() => choose(i)}
          >
            <kbd>{i === 0 ? "A" : "B"}</kbd> {o.label}
            {item.correct === i ? " ✓" : ""}
          </button>
        ))}
      </div>
      {item.options[item.correct]?.note && (
        <div class="ctl-small">
          Només per a tu: {item.options[item.correct].note}
        </div>
      )}
      <div class="ctl-state">
        {chosen < 0
          ? "Encara no ha triat"
          : `Ha triat ${item.options[chosen]?.label} — ${chosen === item.correct ? "✓ correcte" : "✗ incorrecte"}`}
      </div>
      <div class="row">
        <button onClick={() => choose(-1)}>Desfés</button>
      </div>
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        off={!asksPublic(game)}
        only={item.seat}
        onAsk={(seat) => props.openAsk(askFor(game, p.index, seat))}
      />
    </div>
  );
}
