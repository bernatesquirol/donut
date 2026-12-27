import { useEffect, useRef, useState } from "preact/hooks";
import {
  groupAnswers,
  leaderboard,
  resultOf,
  scoringWrites,
} from "../show/ask";
import { paths, type Db } from "../show/db";
import { gamePoints, stageOf, totals } from "../show/stage";
import { loadControl, publishStage, saveControl } from "../show/store";
import {
  GAME_LABEL,
  isGame,
  newControl,
  progressOf,
  WILDCARDS,
  type Answer,
  type Control,
  type GameItem,
  type GameProgress,
  type Player,
  type SceneKind,
  type Show,
  type WildcardId,
} from "../show/types";
import {
  DonutControl,
  QuoteControl,
  SongControl,
  SpellingControl,
  type AskSpec,
} from "./Controllers";
import { ReadOut } from "./TextBlocks";

/**
 * The show, running. Left: where we are. Middle: the game on stage. Right:
 * the contestants' scores and wildcards, and the public.
 *
 * Every action goes through `update`, which saves the control (so a reloaded
 * tab carries on) and publishes the stage the big screen and the phones read.
 */
export function Live(props: {
  db: Db;
  show: Show;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const { db, show } = props;
  const [control, setControl] = useState<Control | null>(null);
  const ref = useRef<Control | null>(null);
  const rev = useRef(0);
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  useEffect(() => {
    let cancelled = false;
    void loadControl(db, show.id).then((c) => {
      if (cancelled) return;
      const next = c ?? newControl(show);
      ref.current = next;
      setControl(next);
      void publishStage(db, stageOf(show, next, ++rev.current));
    });
    return () => {
      cancelled = true;
    };
  }, [show.id]);

  // An edited show (renamed contestant, fixed answer) goes straight to the stage.
  useEffect(() => {
    if (ref.current)
      void publishStage(db, stageOf(show, ref.current, ++rev.current));
  }, [show]);

  useEffect(
    () =>
      db.on<Record<string, Player>>(paths.players(show.id), (v) =>
        setPlayers(v ?? {}),
      ),
    [show.id],
  );

  const askId = control?.ask?.id ?? "";
  useEffect(() => {
    setAnswers({});
    if (!askId) return;
    return db.on<Record<string, Answer>>(paths.answers(show.id, askId), (v) =>
      setAnswers(v ?? {}),
    );
  }, [show.id, askId]);

  function update(fn: (c: Control) => Control): void {
    const prev = ref.current;
    if (!prev) return;
    const next = fn(prev);
    if (next === prev) return;
    ref.current = next;
    setControl(next);
    void saveControl(db, next);
    void publishStage(db, stageOf(show, next, ++rev.current));
  }

  if (!control) return <div class="card muted">Carregant…</div>;

  const t = totals(show, control);
  const current = show.order[control.step];
  const game = control.scene === "game" && isGame(current) ? current : null;

  // Which of the presenter's texts it is time for.
  const now = game && progressOf(control, game);
  const atStart = !!now && (now.type === "donut" || now.index === 0);
  const atEnd =
    !!now &&
    game.type !== "donut" &&
    now.type !== "donut" &&
    now.index >= game.items.length;

  function go(scene: SceneKind, step = control!.step): void {
    update((c) => ({ ...c, scene, step }));
  }

  function setProgress<P extends GameProgress>(
    g: GameItem,
    fn: (p: P) => P,
  ): void {
    update((c) => {
      const before = progressOf(c, g) as P;
      const after = fn(before);
      return after === before
        ? c
        : { ...c, progress: { ...c.progress, [g.id]: after } };
    });
  }

  function openAsk(spec: AskSpec): void {
    update((c) => {
      const seq = c.askSeq + 1;
      const wildcards: Control["wildcards"] = [
        [...c.wildcards[0]],
        [...c.wildcards[1]],
      ];
      if (
        spec.wildcard &&
        spec.seat >= 0 &&
        !wildcards[spec.seat].includes("public")
      ) {
        wildcards[spec.seat].push("public");
      }
      return {
        ...c,
        askSeq: seq,
        wildcards,
        ask: {
          id: `a${seq}_${Date.now().toString(36)}`,
          kind: spec.kind,
          seat: spec.seat,
          heading: spec.heading,
          prompt: spec.prompt,
          options: spec.options,
          expected: spec.expected,
          phase: "open",
          overrides: {},
          scored: false,
          result: null,
        },
      };
    });
  }

  function toggleWildcard(seat: number, id: WildcardId): void {
    update((c) => {
      const w: Control["wildcards"] = [
        [...c.wildcards[0]],
        [...c.wildcards[1]],
      ];
      w[seat] = w[seat].includes(id)
        ? w[seat].filter((x) => x !== id)
        : [...w[seat], id];
      return { ...c, wildcards: w };
    });
  }

  function adjust(g: GameItem, seat: number, delta: number): void {
    update((c) => {
      const a: [number, number] = [...(c.adjust[g.id] ?? [0, 0])];
      a[seat] += delta;
      return { ...c, adjust: { ...c.adjust, [g.id]: a } };
    });
  }

  async function reveal(): Promise<void> {
    const ask = ref.current?.ask;
    if (!ask || ask.scored) return;
    await db.update("", scoringWrites(show, ask, answers, players));
    const result = resultOf(ask, answers);
    update((c) =>
      c.ask
        ? { ...c, ask: { ...c.ask, phase: "revealed", scored: true, result } }
        : c,
    );
  }

  const hasWildcard: [boolean, boolean] = [
    !control.wildcards[0].includes("public"),
    !control.wildcards[1].includes("public"),
  ];
  const common = {
    show,
    openAsk,
    asking: !!control.ask,
    hasWildcard,
  };

  return (
    <div class="live">
      <aside class="live-left">
        <section class="card">
          <h2>Sessió</h2>
          {props.isOpen ? (
            <div class="open-badge">● OBERTA A LES PANTALLES</div>
          ) : (
            <button class="primary" onClick={props.onOpen}>
              Obrir aquesta sessió a les pantalles
            </button>
          )}
        </section>
        <section class="card">
          <h2>Pantalla</h2>
          <ol class="order">
            <li
              class={control.scene === "lobby" ? "here" : ""}
              onClick={() => go("lobby")}
            >
              Inici · QR
            </li>
            {show.order.map((item, i) => {
              const here =
                (control.scene === "game" || control.scene === "break") &&
                control.step === i;
              return (
                <li
                  key={item.id}
                  class={`${here ? "here" : ""} ${item.type === "break" ? "brk" : ""}`}
                  onClick={() =>
                    go(item.type === "break" ? "break" : "game", i)
                  }
                >
                  {item.type === "break"
                    ? `Publicitat · ${item.label}`
                    : item.title || GAME_LABEL[item.type]}
                </li>
              );
            })}
            <li
              class={control.scene === "scores" ? "here" : ""}
              onClick={() => go("scores")}
            >
              Recompte final
            </li>
            <li
              class={control.scene === "winner" ? "here" : ""}
              onClick={() => go("winner")}
            >
              Guanyador
            </li>
          </ol>
          {control.scene === "winner" && (
            <button
              class="primary wide"
              onClick={() =>
                update((c) => ({ ...c, winnerRevealed: !c.winnerRevealed }))
              }
            >
              {control.winnerRevealed
                ? "Amagar el guanyador"
                : "🏆 Revelar el guanyador"}
            </button>
          )}
          <button
            class="sm danger wide"
            onClick={() => {
              if (
                confirm(
                  "Començar el programa de zero? S'esborren totes les puntuacions dels concursants.",
                )
              ) {
                update(() => newControl(show));
              }
            }}
          >
            Reiniciar el programa
          </button>
        </section>
      </aside>

      <main class="live-main">
        {control.scene === "game" && game ? (
          <section class="card">
            <h2>{game.title || GAME_LABEL[game.type]}</h2>
            <ReadOut game={game} place="intro" open={atStart} />
            {game.type === "spelling" && (
              <SpellingControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "song" && (
              <SongControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "quote" && (
              <QuoteControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            {game.type === "donut" && (
              <DonutControl
                {...common}
                game={game}
                progress={progressOf(control, game) as never}
                setProgress={(fn) => setProgress(game, fn)}
              />
            )}
            <ReadOut game={game} place="outro" open={atEnd} />
          </section>
        ) : (
          <section class="card">
            <h2>A la pantalla</h2>
            <div class="ctl-big">
              {control.scene === "lobby" && "Inici · QR per unir-se"}
              {control.scene === "break" &&
                `Publicitat · ${current?.type === "break" ? current.label : ""}`}
              {control.scene === "scores" && "Recompte final"}
              {control.scene === "winner" &&
                (control.winnerRevealed
                  ? "Guanyador revelat"
                  : "Guanyador (amagat)")}
            </div>
            <p class="muted">Tria una prova a l'esquerra per portar-la.</p>
          </section>
        )}

        {control.ask && (
          <AskPanel
            control={control}
            answers={answers}
            players={players}
            onPhase={(phase) =>
              update((c) => (c.ask ? { ...c, ask: { ...c.ask, phase } } : c))
            }
            onOverride={(key, value) =>
              update((c) =>
                c.ask
                  ? {
                      ...c,
                      ask: {
                        ...c.ask,
                        overrides: { ...c.ask.overrides, [key]: value },
                      },
                    }
                  : c,
              )
            }
            onReveal={() => void reveal()}
            onClear={() => update((c) => ({ ...c, ask: null }))}
          />
        )}
      </main>

      <aside class="live-right">
        <section class="card">
          <h2>Concursants</h2>
          {[0, 1].map((s) => (
            <div class="contestant" key={s}>
              <div class="row">
                <b class="grow">{show.players[s]}</b>
                <span class="total">{t[s]}</span>
              </div>
              <div class="row wild-chips">
                {WILDCARDS.map((w) => (
                  <button
                    key={w.id}
                    class={`chip ${control.wildcards[s].includes(w.id) ? "used" : ""}`}
                    title={`${w.label} — clica per marcar-lo com a gastat`}
                    onClick={() => toggleWildcard(s, w.id)}
                  >
                    {w.icon}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <table class="pts">
            <tbody>
              {show.order.filter(isGame).map((g) => {
                const pts = gamePoints(g, control);
                return (
                  <tr key={g.id}>
                    <td>{g.title || GAME_LABEL[g.type]}</td>
                    {[0, 1].map((s) => (
                      <td key={s} class="nowrap">
                        <button class="xs" onClick={() => adjust(g, s, -1)}>
                          −
                        </button>
                        <b>{pts[s]}</b>
                        <button class="xs" onClick={() => adjust(g, s, 1)}>
                          +
                        </button>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section class="card">
          <h2>Públic · {Object.keys(players).length} connectats</h2>
          <ol class="board">
            {leaderboard(players, 15).map((p) => (
              <li key={p.id}>
                <span class="grow">{p.name}</span>
                <b>{p.points}</b>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}

function AskPanel(props: {
  control: Control;
  answers: Record<string, Answer>;
  players: Record<string, Player>;
  onPhase: (phase: "open" | "closed") => void;
  onOverride: (key: string, value: boolean) => void;
  onReveal: () => void;
  onClear: () => void;
}) {
  const ask = props.control.ask!;
  const groups = groupAnswers(ask, props.answers);
  const total = Object.keys(props.answers).length;
  const right = groups
    .filter((g) => g.correct)
    .reduce((n, g) => n + g.count, 0);
  const locked = ask.phase === "revealed";

  return (
    <section class="card ask-panel">
      <h2>👥 Pregunta al públic · {ask.heading}</h2>
      <div class="ctl-text">{ask.prompt}</div>
      <div class="muted">
        Resposta bona:{" "}
        <b>
          {ask.kind === "quote"
            ? ask.options[ask.expected.option]
            : ask.expected.text}
        </b>
        {ask.kind === "song" && <> — {ask.expected.artist}</>}
      </div>
      <div class="ask-status">
        {ask.phase === "open"
          ? "● OBERTA"
          : ask.phase === "closed"
            ? "TANCADA"
            : "RESULTAT A LA PANTALLA"}{" "}
        · {total} respostes · {right} bones
      </div>
      <div class="row">
        {ask.phase === "open" && (
          <button class="primary" onClick={() => props.onPhase("closed")}>
            Tancar respostes
          </button>
        )}
        {ask.phase === "closed" && (
          <>
            <button onClick={() => props.onPhase("open")}>Reobrir</button>
            <button class="primary" onClick={props.onReveal}>
              Mostrar el resultat i donar punts
            </button>
          </>
        )}
        <button class="danger" onClick={props.onClear}>
          {locked ? "Treure de la pantalla" : "Cancel·lar"}
        </button>
      </div>
      {groups.length > 0 && (
        <table class="groups">
          <thead>
            <tr>
              <th>Resposta</th>
              {ask.kind === "song" && <th>Artista</th>}
              <th>Vots</th>
              <th>{ask.kind === "song" ? "Títol" : "Bona"}</th>
              {ask.kind === "song" && <th>Artista</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key}>
                <td>{g.text || "—"}</td>
                {ask.kind === "song" && <td>{g.artist || "—"}</td>}
                <td>{g.count}</td>
                <td>
                  <button
                    class={`verdict ${g.correct ? "yes" : "no"} ${g.correct !== g.autoCorrect ? "changed" : ""}`}
                    disabled={locked || ask.kind === "quote"}
                    onClick={() => props.onOverride(g.key, !g.correct)}
                  >
                    {g.correct ? "✓" : "✗"}
                  </button>
                </td>
                {ask.kind === "song" && (
                  <td>
                    <button
                      class={`verdict ${g.artistOk ? "yes" : "no"} ${g.artistOk !== g.autoArtist ? "changed" : ""}`}
                      disabled={locked || !g.correct}
                      onClick={() =>
                        props.onOverride(`${g.key} ·artist`, !g.artistOk)
                      }
                    >
                      {g.artistOk ? "✓" : "✗"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
