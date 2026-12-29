import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { Preview } from "../creator/Preview";
import { ALPHABET, boardProgress, newEntry, type Entry } from "../doc/types";
import type { SceneTap } from "../game/Scene";
import { SCHEMAS } from "../show/schema";
import { DONUT_SECONDS, type DonutGame } from "../show/types";
import { Field, ItemsEditor } from "./ItemsEditor";

interface Open {
  seat: number;
  id: string;
  box: NonNullable<SceneTap["box"]>;
}

/** For a letter whose contestant has no question drawn at this width. */
const MIDDLE: Open["box"] = { x: 0.25, y: 0.5, w: 0.5, h: 0.2 };

/**
 * The donut in the preparation screen. The real board on top, edited in
 * place: click a question or a letter and its form opens over it. Every
 * letter of one contestant is listed underneath.
 */
export function DonutEditor(props: {
  game: DonutGame;
  players: [string, string];
  /** What the show will put on the clocks, whatever the document says. */
  seconds: number;
  onChange: (game: DonutGame) => void;
  onPlayers: (players: [string, string]) => void;
  onSeconds: (seconds: number) => void;
}) {
  const { game } = props;
  const config = useMemo(() => loadConfig(), []);
  const [seat, setSeat] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const [open, setOpen] = useState<Open | null>(null);
  const form = useRef<HTMLDivElement>(null);

  const board = game.doc.boards[seat];
  const index = board.entries.findIndex((e) => e.id === selected);
  // Both are compared by identity in the preview, which redraws on a new one.
  const doc = useMemo(
    () => ({ ...game.doc, title: game.title, timeLimit: props.seconds }),
    [game.doc, game.title, props.seconds],
  );
  const selection = useMemo(
    () => (index < 0 ? null : { seat, index }),
    [seat, index],
  );

  function setEntries(entries: Entry[]): void {
    props.onChange({
      ...game,
      doc: {
        ...game.doc,
        boards: game.doc.boards.map((b, i) =>
          i === seat ? { ...b, entries } : b,
        ),
      },
    });
  }

  const opened = open && board.entries.find((e) => e.id === open.id);
  useEffect(() => {
    form.current
      ?.querySelector<HTMLElement>("textarea")
      ?.focus({ preventScroll: true });
  }, [open]);

  const present = new Set(board.entries.map((e) => e.letter));
  const absent = [...ALPHABET].filter((l) => !present.has(l));

  return (
    <div>
      <div class="donut-names">
        {[0, 1].map((i) => (
          <label key={i} class="field">
            <span>Concursant {i === 0 ? "esquerra" : "dreta"}</span>
            <input
              type="text"
              value={props.players[i]}
              onInput={(e) => {
                const players: [string, string] = [...props.players];
                players[i] = e.currentTarget.value;
                props.onPlayers(players);
              }}
            />
          </label>
        ))}
        <label class="field">
          <span>Segons</span>
          <input
            type="number"
            class="num"
            min={10}
            value={props.seconds}
            onChange={(e) =>
              props.onSeconds(Number(e.currentTarget.value) || DONUT_SECONDS)
            }
          />
        </label>
      </div>
      <p class="muted">
        Clica una pista o una lletra del Donut per canviar-la.
      </p>
      <div class="donut-board">
        <Preview
          config={config}
          doc={doc}
          selection={selection}
          pickQuestions
          onTap={(tap) => {
            const id = tap && game.doc.boards[tap.seat]?.entries[tap.index]?.id;
            if (!tap || !id) {
              setSelected(null);
              setOpen(null);
              return;
            }
            setSeat(tap.seat);
            setSelected(id);
            setOpen({ seat: tap.seat, id, box: tap.box ?? MIDDLE });
          }}
        />
        {open && opened && (
          <div
            ref={form}
            class="board-form"
            style={{
              left: `${open.box.x * 100}%`,
              top: `${open.box.y * 100}%`,
              width: `${open.box.w * 100}%`,
              minHeight: `${open.box.h * 100}%`,
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Enter") setOpen(null);
            }}
          >
            <div class="row">
              <b class="grow">
                {opened.letter} · {props.players[open.seat]}
              </b>
              <button class="sm primary" onClick={() => setOpen(null)}>
                ✓ Fet
              </button>
            </div>
            {["clue", "answer"].map((name) => (
              <Field
                key={name}
                schema={SCHEMAS.donut.item}
                name={name}
                item={opened}
                players={props.players}
                onChange={(p) =>
                  setEntries(
                    board.entries.map((e) =>
                      e.id === opened.id ? { ...e, ...p } : e,
                    ),
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
      <div class="row tabs donut-tabs">
        {game.doc.boards.slice(0, 2).map((b, i) => {
          const p = boardProgress(b);
          return (
            <button
              key={b.id}
              class={`tab ${i === seat ? "selected" : ""}`}
              onClick={() => {
                setSeat(i);
                setSelected(null);
                setOpen(null);
              }}
            >
              Donut {i + 1} · {props.players[i]}{" "}
              <span class="muted">
                {p.done}/{p.total}
              </span>
            </button>
          );
        })}
        <span class="grow" />
        {absent.length > 0 && (
          <button
            class="sm"
            title={absent.join(" ")}
            onClick={() =>
              setEntries([...board.entries, ...absent.map((l) => newEntry(l))])
            }
          >
            + Lletres que falten ({absent.length})
          </button>
        )}
      </div>
      <div class="donut-letters">
        <ItemsEditor
          key={board.id}
          schema={SCHEMAS.donut.item}
          noun={SCHEMAS.donut.noun}
          items={board.entries}
          players={props.players}
          onChange={setEntries}
          selected={selected}
          onSelect={(id) => {
            setSelected(id);
            setOpen(null);
          }}
        />
      </div>
    </div>
  );
}
