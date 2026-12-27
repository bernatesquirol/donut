import { useMemo, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { Preview } from "../creator/Preview";
import { ALPHABET, boardProgress, newEntry, type Entry } from "../doc/types";
import { SCHEMAS } from "../show/schema";
import type { DonutGame } from "../show/types";
import { ItemsEditor } from "./ItemsEditor";

/**
 * The donut in the preparation screen: the real board on top, and one
 * contestant's letters underneath. Clicking a letter goes to its row.
 */
export function DonutEditor(props: {
  game: DonutGame;
  players: [string, string];
  /** What the show will put on the clocks, whatever the document says. */
  seconds: number;
  editing: boolean;
  onEdit: () => void;
  onChange: (game: DonutGame) => void;
}) {
  const { game } = props;
  const config = useMemo(() => loadConfig(), []);
  const [seat, setSeat] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const board = game.doc.boards[seat];
  const index = board.entries.findIndex((e) => e.id === selected);
  // Both are compared by identity in the preview, which redraws on a new one.
  const doc = useMemo(
    () => ({ ...game.doc, timeLimit: props.seconds }),
    [game.doc, props.seconds],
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

  const present = new Set(board.entries.map((e) => e.letter));
  const absent = [...ALPHABET].filter((l) => !present.has(l));

  return (
    <div>
      <Preview
        config={config}
        doc={doc}
        selection={selection}
        onTap={(tap) => {
          if (!tap) return setSelected(null);
          setSeat(tap.seat);
          setSelected(
            game.doc.boards[tap.seat]?.entries[tap.index]?.id ?? null,
          );
        }}
      />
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
        {props.editing && absent.length > 0 && (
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
          editing={props.editing}
          onEdit={props.onEdit}
          onChange={setEntries}
          selected={selected}
          onSelect={setSelected}
        />
      </div>
    </div>
  );
}
