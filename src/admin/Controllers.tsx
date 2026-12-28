import { useEffect, useRef, useState } from "preact/hooks";
import { loadConfig, type AppConfig } from "../config";
import { startConsole, type ConsoleHandle } from "../game/console";
import { guideRows } from "../game/controls";
import type { Match } from "../game/match";
import { WARN_AT, type CuePlayer } from "../show/cues";
import { SongPlayer, soundOf, type SoundState } from "../show/song";
import type {
  AskExpected,
  AskKind,
  DonutGame,
  DonutProgress,
  GameProgress,
  QuoteGame,
  QuoteProgress,
  Show,
  SongGame,
  SongProgress,
  SpellingGame,
  SpellingProgress,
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
  cues: CuePlayer;
}

/** Keys for a controller, ignored while typing in a field. */
export function useKeys(
  map: Record<string, () => void>,
  deps: unknown[],
): void {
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
      const run = map[e.key] ?? map[e.key.toLowerCase()];
      if (!run) return;
      e.preventDefault();
      run();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, deps);
}

function WildcardButtons(props: {
  players: [string, string];
  wildcardsLeft: [number, number];
  asking: boolean;
  only?: number;
  onAsk: (seat: number) => void;
}) {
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
            👥 Comodí del públic · {props.players[s]} ({props.wildcardsLeft[s]})
          </button>
        ),
      )}
    </div>
  );
}

// --- Picalletres -------------------------------------------------------------

export function SpellingControl(props: Common<SpellingGame, SpellingProgress>) {
  const { game, progress: p, setProgress, show } = props;
  const item = game.items[p.index];

  const mark = (m: "correct" | "wrong" | "open") =>
    setProgress((q) => ({
      ...q,
      marks: q.marks.map((x, i) => (i === q.index ? m : x)),
      revealed: m !== "open" || q.revealed,
    }));
  const go = (delta: number) =>
    setProgress((q) => ({
      ...q,
      index: Math.max(0, Math.min(game.items.length, q.index + delta)),
      revealed: false,
    }));

  useKeys(
    {
      Enter: () => mark("correct"),
      Backspace: () => mark("wrong"),
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
      v: () => setProgress((q) => ({ ...q, revealed: !q.revealed })),
    },
    [game.items.length],
  );

  if (!item) {
    return (
      <div class="ctl">
        <div class="ctl-big">Fi del Picalletres</div>
        <button onClick={() => go(-1)}>← Torna a l'última paraula</button>
      </div>
    );
  }

  return (
    <div class="ctl">
      <div class="ctl-kicker">
        PARAULA {p.index + 1} DE {game.items.length} · {show.players[item.seat]}
      </div>
      <div class="ctl-big">{item.word}</div>
      <div class="ctl-text">{item.definition}</div>
      <div class={`ctl-state ${p.marks[p.index]}`}>
        {p.marks[p.index] === "correct"
          ? "✓ Correcte"
          : p.marks[p.index] === "wrong"
            ? "✗ Incorrecte"
            : "Sense marcar"}
        {p.revealed ? " · paraula a la pantalla" : ""}
      </div>
      <div class="row">
        <button class="good" onClick={() => mark("correct")}>
          ✓ Correcte <kbd>Enter</kbd>
        </button>
        <button class="bad" onClick={() => mark("wrong")}>
          ✗ Incorrecte <kbd>⌫</kbd>
        </button>
        <button onClick={() => mark("open")}>Desmarca</button>
        <button
          onClick={() => setProgress((q) => ({ ...q, revealed: !q.revealed }))}
        >
          {p.revealed ? "Amaga la paraula" : "Mostra la paraula"} <kbd>V</kbd>
        </button>
      </div>
      <div class="row">
        <button onClick={() => go(-1)} disabled={p.index === 0}>
          ← Anterior
        </button>
        <button class="primary" onClick={() => go(1)}>
          Següent →{" "}
        </button>
      </div>
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        only={item.seat}
        onAsk={(seat) =>
          props.openAsk({
            kind: "spell",
            seat,
            heading: `PICALLETRES · PARAULA ${p.index + 1}`,
            prompt: item.definition,
            options: [],
            expected: { text: item.word, artist: "", option: -1 },
            question: item.id,
            wildcard: true,
          })
        }
      />
      <ItemDots
        labels={game.items.map((it) => it.word)}
        marks={p.marks}
        index={p.index}
        onPick={(i) =>
          setProgress((q) => ({ ...q, index: i, revealed: false }))
        }
      />
    </div>
  );
}

function ItemDots(props: {
  labels: string[];
  marks: string[];
  index: number;
  onPick: (i: number) => void;
}) {
  return (
    <div class="dots">
      {props.labels.map((l, i) => (
        <button
          key={i}
          class={`dot ${props.marks[i] ?? "open"} ${i === props.index ? "here" : ""}`}
          title={l}
          onClick={() => props.onPick(i)}
        >
          {i + 1}
        </button>
      ))}
    </div>
  );
}

// --- Endevina la cançó -------------------------------------------------------

export function SongControl(props: Common<SongGame, SongProgress>) {
  const { game, progress: p, setProgress, show } = props;
  const item = game.items[p.index];
  const player = useRef<SongPlayer | null>(null);
  const video = useRef<HTMLDivElement>(null);
  const [sound, setSound] = useState<{
    state: SoundState;
    message: string;
    video: boolean;
  }>({ state: "loading", message: "", video: false });

  useEffect(() => {
    const sp = new SongPlayer(video.current!);
    sp.onPlaying = (playing) =>
      setProgress((q) => (q.playing === playing ? q : { ...q, playing }));
    sp.onState = (state, message) =>
      setSound((s) => ({ ...s, state, message }));
    player.current = sp;
    return () => {
      sp.destroy();
      setProgress((q) => ({ ...q, playing: false }));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    player.current?.load(null);
    setSound({ state: "loading", message: "", video: false });
    if (!item) return;
    void soundOf(show.id, item).then((s) => {
      if (cancelled) return;
      setSound({
        state: "loading",
        message: "",
        video: s?.kind === "youtube",
      });
      player.current?.load(s);
    });
    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.link, item?.start]);

  // After an error too: trying again is sometimes all it takes.
  const ready = sound.state === "ready" || sound.state === "error";
  const play = () => player.current?.play(item?.seconds ?? 0);
  const buzz = (seat: number) => {
    player.current?.stop();
    setProgress((q) => ({ ...q, buzzed: seat }));
  };
  const rule = (title: boolean, artist: boolean) =>
    setProgress((q) => ({
      ...q,
      results: q.results.map((r, i) =>
        i === q.index ? { seat: q.buzzed, title, artist: title && artist } : r,
      ),
      revealed: true,
    }));
  const wrong = () =>
    setProgress((q) => {
      const failed = [...new Set([...q.failed, q.buzzed])].filter(
        (s) => s >= 0,
      );
      // Rebound: the other contestant gets a go, unless they already failed it.
      const other = q.buzzed === 0 ? 1 : 0;
      return {
        ...q,
        failed,
        buzzed: q.buzzed >= 0 && !failed.includes(other) ? other : -1,
      };
    });
  const nobody = () =>
    setProgress((q) => ({
      ...q,
      results: q.results.map((r, i) =>
        i === q.index ? { seat: -1, title: false, artist: false } : r,
      ),
      revealed: true,
    }));
  const go = (delta: number) => {
    player.current?.stop();
    setProgress((q) => ({
      ...q,
      index: Math.max(0, Math.min(game.items.length, q.index + delta)),
      buzzed: -1,
      failed: [],
      revealed: false,
      playing: false,
    }));
  };

  useKeys(
    {
      " ": () => (player.current?.playing ? player.current.stop() : play()),
      "1": () => buzz(0),
      "2": () => buzz(1),
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
    },
    [item?.id],
  );

  if (!item) {
    return (
      <div class="ctl">
        <div key="video" class="song-video" ref={video} hidden />
        <div class="ctl-big">Fi d'Endevina la cançó</div>
        <button onClick={() => go(-1)}>← Torna a l'última cançó</button>
      </div>
    );
  }

  const result = p.results[p.index];
  const phases = [...new Set(game.items.map((s) => s.seconds))];

  return (
    <div class="ctl">
      {/* First here and on the "fi" screen, so it is the same element: moving
          a video's frame reloads it. */}
      <div key="video" class="song-video" ref={video} hidden={!sound.video} />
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

      <div class="row audio-row">
        {sound.state === "none" && (
          <span class="error">
            Aquesta cançó no té ni fitxer ni enllaç de YouTube (Preparació).
          </span>
        )}
        {sound.state === "error" && <span class="error">{sound.message}</span>}
        {sound.state === "loading" && <span class="muted">Carregant…</span>}
        <button class="primary" disabled={!ready} onClick={play}>
          ▶ {item.seconds} s <kbd>Espai</kbd>
        </button>
        <button disabled={!ready} onClick={() => player.current?.more(3)}>
          +3 s
        </button>
        <button disabled={!ready} onClick={() => player.current?.more(0)}>
          ▶ Continua
        </button>
        <button disabled={!ready} onClick={() => player.current?.stop()}>
          ■ Atura
        </button>
        <span class={p.playing ? "live-dot on" : "live-dot"}>
          {p.playing ? "SONANT" : ""}
        </span>
      </div>

      <div class="row">
        {[0, 1].map((s) => (
          <button
            key={s}
            class={p.buzzed === s ? "buzz on" : "buzz"}
            disabled={p.failed.includes(s)}
            onClick={() => buzz(s)}
          >
            🔔 {show.players[s]} <kbd>{s + 1}</kbd>
          </button>
        ))}
      </div>
      <div class="ctl-state">
        {p.buzzed >= 0
          ? `Respon ${show.players[p.buzzed]}`
          : "Ningú no ha picat"}
        {p.failed.length > 0 &&
          ` · ha fallat ${p.failed.map((s) => show.players[s]).join(", ")}`}
        {result &&
          (result.seat < 0
            ? " · ningú no l'ha encertat"
            : ` · ${result.title ? "títol" : ""}${result.artist ? " + artista" : ""}`)}
      </div>
      <div class="row">
        <button
          class="good"
          disabled={p.buzzed < 0}
          onClick={() => rule(true, false)}
        >
          ✓ Títol
        </button>
        <button
          class="good"
          disabled={p.buzzed < 0}
          onClick={() => rule(true, true)}
        >
          ✓ Títol + artista
        </button>
        <button class="bad" disabled={p.buzzed < 0} onClick={wrong}>
          ✗ Falla (rebot)
        </button>
        <button onClick={nobody}>Ningú · revela</button>
        <button
          onClick={() => setProgress((q) => ({ ...q, revealed: !q.revealed }))}
        >
          {p.revealed ? "Amaga" : "Revela"}
        </button>
      </div>
      <div class="row">
        <button onClick={() => go(-1)} disabled={p.index === 0}>
          ← Anterior
        </button>
        <button class="primary" onClick={() => go(1)}>
          Següent →
        </button>
      </div>
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        only={p.buzzed >= 0 ? p.buzzed : undefined}
        onAsk={(seat) =>
          props.openAsk({
            kind: "song",
            seat,
            heading: `ENDEVINA LA CANÇÓ · CANÇÓ ${p.index + 1}`,
            prompt: "Quina cançó és? Títol i artista.",
            options: [],
            expected: {
              text: item.title,
              textAlso: item.titleAlso,
              artist: item.artist,
              artistAlso: item.artistAlso,
              option: -1,
            },
            question: item.id,
            wildcard: true,
          })
        }
      />
      <ItemDots
        labels={game.items.map((s) => s.title)}
        marks={p.results.map((r) =>
          !r ? "open" : r.seat >= 0 && r.title ? "correct" : "wrong",
        )}
        index={p.index}
        onPick={(i) => {
          player.current?.stop();
          setProgress((q) => ({
            ...q,
            index: i,
            buzzed: -1,
            failed: [],
            revealed: false,
            playing: false,
          }));
        }}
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
  const go = (delta: number) =>
    setProgress((q) => ({
      ...q,
      index: Math.max(0, Math.min(game.items.length, q.index + delta)),
      revealed: false,
    }));

  useKeys(
    {
      a: () => choose(0),
      b: () => choose(1),
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
    },
    [game.items.length],
  );

  if (!item) {
    return (
      <div class="ctl">
        <div class="ctl-big">Fi de Qui ho ha dit?</div>
        <button onClick={() => go(-1)}>← Torna a l'última frase</button>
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
        <button onClick={() => go(-1)} disabled={p.index === 0}>
          ← Anterior
        </button>
        <button class="primary" onClick={() => go(1)}>
          Següent →
        </button>
      </div>
      <WildcardButtons
        players={show.players}
        wildcardsLeft={props.wildcardsLeft}
        asking={props.asking}
        only={item.seat}
        onAsk={(seat) =>
          props.openAsk({
            kind: "quote",
            seat,
            heading: `QUI HO HA DIT? · FRASE ${p.index + 1}`,
            prompt: item.quote,
            options: item.options.map((o) => publicName(o.label)),
            expected: {
              text: publicName(item.options[item.correct]?.label ?? ""),
              artist: "",
              option: item.correct,
            },
            question: item.id,
            wildcard: true,
          })
        }
      />
      <ItemDots
        labels={game.items.map((q) => q.quote)}
        marks={p.chosen.map((c, i) =>
          c < 0 ? "open" : c === game.items[i].correct ? "correct" : "wrong",
        )}
        index={p.index}
        onPick={(i) =>
          setProgress((q) => ({ ...q, index: i, revealed: false }))
        }
      />
    </div>
  );
}

// --- El Donut ----------------------------------------------------------------

/** Whose letter is on the table: "0/C". */
function letterOf(m: Match): string {
  return `${m.snapshot.turn}/${m.entry?.letter ?? ""}`;
}

export function DonutControl(
  props: Common<DonutGame, DonutProgress> & {
    /** A letter was ruled; `running`, and the clock goes on to the next. */
    onRuled: (question: string, running: boolean) => void;
    /** A letter was passed: it comes back later, so nothing is revealed. */
    onPassed: (question: string) => void;
    /** The clock starts: the board has to be in sight. */
    onStart: () => void;
  },
) {
  const { game, show, cues } = props;
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<ConsoleHandle | null>(null);
  const setProgress = useRef(props.setProgress);
  setProgress.current = props.setProgress;
  const on = useRef(props);
  on.current = props;

  useEffect(() => {
    let disposed = false;
    const config = donutConfig(show);
    const doc = {
      ...game.doc,
      title: game.title || game.doc.title,
      timeLimit: show.settings.donutSeconds || 180,
    };

    void startConsole(host.current!, {
      config,
      doc,
      keyCard: false,
      onEvent: (event) => {
        const m = handle.current?.game.match;
        if (!m) return;
        if (event === "start") on.current.onStart();
        if (event === "pass") on.current.onPassed(letterOf(m));
        // Reported before the match moves on, so this is still the letter.
        if (event === "correct" || event === "wrong")
          on.current.onRuled(letterOf(m), m.snapshot.running);
      },
      onCue: (event) => {
        // The console ticks through its last seconds; one of them is the warning.
        if (event === "tick") {
          const ms = handle.current?.game.match.seat.remainingMs ?? 0;
          if (Math.ceil(ms / 1000) !== WARN_AT) return false;
          cues.play("warning");
          return true;
        }
        if (event !== "correct" && event !== "wrong" && event !== "timeup")
          return false;
        if (!cues.custom(event)) return false;
        cues.play(event);
        return true;
      },
      onState: (state) => {
        const correct: [number, number] = [
          state.seats[0]?.correct ?? 0,
          state.seats[1]?.correct ?? 0,
        ];
        setProgress.current((q) =>
          q.correct[0] === correct[0] && q.correct[1] === correct[1]
            ? q
            : { ...q, correct },
        );
      },
    }).then((h) => {
      if (disposed) {
        h.destroy();
        return;
      }
      handle.current = h;
      setProgress.current((q) => ({ ...q, room: h.room }));
    });

    return () => {
      disposed = true;
      handle.current?.destroy();
      handle.current = null;
    };
  }, [game.id, game.doc.id]);

  function askRoom(): void {
    const h = handle.current;
    if (!h) return;
    const m = h.game.match;
    m.stop();
    const entry = m.entry;
    if (!entry) return;
    const seat = m.snapshot.turn;
    props.openAsk({
      question: letterOf(m),
      kind: "word",
      seat,
      heading: `${entry.contains ? "CONTÉ LA" : "COMENÇA PER"} ${entry.letter}`,
      prompt: entry.clue,
      options: [],
      expected: { text: entry.answer, artist: "", option: -1 },
      wildcard: false,
    });
  }

  return (
    <div class="ctl donut-ctl">
      <div class="donut-host" ref={host} />
      <div class="row">
        <button class="wild" disabled={props.asking} onClick={askRoom}>
          👥 Atura el temps i pregunta al públic
        </button>
        <span class="muted">
          Punts del Donut: {show.players[0]} {props.progress.correct[0]} ·{" "}
          {show.players[1]} {props.progress.correct[1]}
        </span>
      </div>
    </div>
  );
}

/**
 * The script's rule unless the show says otherwise: a wrong answer costs the
 * letter, not the turn.
 */
function donutConfig(show: Show): AppConfig {
  const config = loadConfig();
  config.game.strikes = show.settings.donutWrongHandsOver ? 1 : 1000;
  return config;
}

/** The console's keys, beside it: off the table the console itself reads. */
export function DonutKeys(props: { show: Show }) {
  // `H` opens the card this list replaces.
  const keys = guideRows(donutConfig(props.show)).filter(
    (k) => k.label !== "H",
  );
  return (
    <section class="card donut-keys">
      <h2>Tecles</h2>
      <dl>
        {keys.map((k) => (
          <div key={k.label}>
            <dt>
              <kbd>{k.label}</kbd>
            </dt>
            <dd>{k.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
