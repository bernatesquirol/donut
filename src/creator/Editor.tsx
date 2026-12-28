import { useEffect, useRef, useState } from "preact/hooks";
import type { AppConfig } from "../config";
import { applyRows, type PasteMode, type PastedRow } from "../doc/paste";
import {
  ALPHABET,
  boardAt,
  boardProgress,
  newBoard,
  newEntry,
  newLiveKey,
  type Board,
  type Entry,
  type GameDoc,
} from "../doc/types";
import { CopyLink } from "./CopyLink";
import { absorbPaste, PasteList } from "./PasteList";
import { Preview } from "./Preview";

interface Props {
  config: AppConfig;
  doc: GameDoc;
  /** Apply a change. Immutable in, immutable out — the preview diffs on it. */
  update: (fn: (doc: GameDoc) => GameDoc) => void;
}

/**
 * The authoring form: the real game on top, a clue per letter underneath.
 *
 * The preview is above rather than beside the form because the thing being
 * authored is two metre-wide donuts — squeezed into a side panel you cannot
 * read the letters, which is the only reason to have a preview at all.
 *
 * One board is edited at a time. They are separate on purpose: the contestants
 * take turns on the same clock, so sharing clues would mean the second one had
 * already heard the answers.
 */
export function Editor({ config, doc, update }: Props) {
  const [seat, setSeat] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  /** What the last paste did, so a table that changed under you says why. */
  const [pasted, setPasted] = useState("");

  const board = boardAt(doc, seat);
  const progress = boardProgress(board);
  const rows = useRef<(HTMLDivElement | null)[]>([]);

  // Clicking a letter on the donut should land you on its row, wherever the
  // list happens to be scrolled to.
  useEffect(() => {
    if (selected === null) return;
    rows.current[selected]?.scrollIntoView({ block: "nearest" });
  }, [seat, selected]);

  function patchBoard(fn: (board: Board) => Board) {
    update((d) => ({
      ...d,
      boards: d.boards.map((b, i) => (i === seat ? fn(b) : b)),
    }));
  }

  function patchEntry(index: number, patch: Partial<Entry>) {
    patchBoard((b) => ({
      ...b,
      entries: b.entries.map((e, i) => (i === index ? { ...e, ...patch } : e)),
    }));
  }

  function removeEntry(index: number) {
    patchBoard((b) => ({
      ...b,
      entries: b.entries.filter((_, i) => i !== index),
    }));
    setSelected(null);
  }

  function addLetter() {
    patchBoard((b) => ({ ...b, entries: [...b.entries, newEntry("?")] }));
    setSelected(board.entries.length);
  }

  /** Top the board up to a full alphabet without touching what is written. */
  function addMissing() {
    const present = new Set(board.entries.map((e) => e.letter));
    const missing = [...ALPHABET].filter((l) => !present.has(l));
    if (missing.length === 0) return;
    patchBoard((b) => ({
      ...b,
      entries: [...b.entries, ...missing.map((l) => newEntry(l))],
    }));
  }

  /** A list pasted from the card below, or straight into the table. */
  function takeRows(rows: PastedRow[], mode: PasteMode, at = 0) {
    if (rows.length === 0) return;
    patchBoard((b) => applyRows(b, rows, mode, at));
    setSelected(null);
    setPasted(
      `${rows.length === 1 ? "S'ha llegit 1 pista" : `S'han llegit ${rows.length} pistes`} per a ` +
        `${board.player || `Concursant ${seat + 1}`}.`,
    );
  }

  function clearBoard() {
    patchBoard((b) => ({ ...newBoard(b.player), id: b.id }));
    setSelected(null);
    setPasted("");
  }

  return (
    <div class="editor">
      <div class="card">
        <Preview
          config={config}
          doc={doc}
          selection={selected === null ? null : { seat, index: selected }}
          onTap={(tap) => {
            if (!tap) {
              setSelected(null);
              return;
            }
            setSeat(tap.seat);
            setSelected(tap.index);
          }}
        />
        <p class="muted">
          És el joc de debò, amb les seves regles: clica una lletra per
          editar-la. Obre <b>Juga amb aquest document</b>, a dalt, per fer una
          ronda amb el teclat.
        </p>
      </div>

      <div class="card">
        <h2>Ronda</h2>
        <div class="row">
          <label class="field grow">
            <span>Títol</span>
            <input
              type="text"
              value={doc.title}
              onInput={(e) =>
                update((d) => ({
                  ...d,
                  title: (e.currentTarget as HTMLInputElement).value,
                }))
              }
            />
          </label>
          <label class="field">
            <span>Segons per concursant</span>
            <input
              class="num"
              type="number"
              min="10"
              max="900"
              value={doc.timeLimit}
              onInput={(e) =>
                update((d) => ({
                  ...d,
                  timeLimit: Math.max(
                    0,
                    Math.round(
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                    ),
                  ),
                }))
              }
            />
          </label>
        </div>
        <p class="muted">
          Identificador: <code>{doc.id}</code>
        </p>
      </div>

      <div class="card">
        <h2>Donuts</h2>
        <div class="row tabs">
          {doc.boards.map((b, i) => {
            const p = boardProgress(b);
            return (
              <button
                key={b.id}
                class={"tab" + (i === seat ? " selected" : "")}
                onClick={() => {
                  setSeat(i);
                  setSelected(null);
                  setPasted("");
                }}
              >
                {b.player || `Concursant ${i + 1}`}
                <span class="muted">
                  {" "}
                  {p.done}/{p.total}
                </span>
              </button>
            );
          })}
        </div>

        <div class="row" style="margin-top:12px">
          <label class="field grow">
            <span>Concursant</span>
            <input
              type="text"
              value={board.player}
              onInput={(e) =>
                patchBoard((b) => ({
                  ...b,
                  player: (e.currentTarget as HTMLInputElement).value,
                }))
              }
            />
          </label>
        </div>

        <div class="letter-list">
          <div class="letter-head">
            <span>Lletra</span>
            <span>Pista que llegeix el presentador</span>
            <span>Resposta</span>
            <span title="La resposta conté la lletra en lloc de començar-hi">
              Conté
            </span>
            <span />
          </div>

          {board.entries.length === 0 && (
            <p class="muted">
              Aquest donut no té cap lletra. Afegeix l'alfabet per començar.
            </p>
          )}

          {board.entries.map((entry, index) => (
            <div
              key={entry.id}
              ref={(el) => {
                rows.current[index] = el;
              }}
              class={
                "letter-row" +
                (index === selected ? " selected" : "") +
                (entry.clue.trim() ? "" : " blank")
              }
              onFocusIn={() => setSelected(index)}
              onPaste={(e) =>
                absorbPaste(
                  e as ClipboardEvent,
                  board,
                  index,
                  (next, count) => {
                    patchBoard(() => next);
                    setSelected(null);
                    setPasted(
                      `${count === 1 ? "S'ha llegit 1 pista" : `S'han llegit ${count} pistes`} per a ` +
                        `${board.player || `Concursant ${seat + 1}`}, a partir ` +
                        `d'aquesta fila.`,
                    );
                  },
                )
              }
            >
              <input
                class="letter"
                type="text"
                value={entry.letter}
                maxLength={2}
                onInput={(e) =>
                  patchEntry(index, {
                    letter:
                      (
                        e.currentTarget as HTMLInputElement
                      ).value.toUpperCase() || "?",
                  })
                }
              />
              <input
                type="text"
                value={entry.clue}
                placeholder="Deixa-la buida perquè la lletra quedi fora de joc"
                onInput={(e) =>
                  patchEntry(index, {
                    clue: (e.currentTarget as HTMLInputElement).value,
                  })
                }
              />
              <input
                type="text"
                value={entry.answer}
                placeholder="resposta"
                onInput={(e) =>
                  patchEntry(index, {
                    answer: (e.currentTarget as HTMLInputElement).value,
                  })
                }
              />
              <input
                type="checkbox"
                checked={entry.contains}
                title="Conté la lletra en lloc de començar-hi"
                onChange={(e) =>
                  patchEntry(index, {
                    contains: (e.currentTarget as HTMLInputElement).checked,
                  })
                }
              />
              <button
                class="sm danger"
                title="Treu aquesta lletra"
                onClick={() => removeEntry(index)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        {pasted && <p class="muted paste-said">{pasted}</p>}

        <div class="row" style="margin-top:12px">
          <button onClick={addMissing}>Afegeix les lletres que falten</button>
          <button onClick={addLetter}>Afegeix una lletra</button>
          <span class="grow" />
          <span class="muted">
            Lletres a punt per jugar: {progress.done} de {progress.total}
          </span>
          <button class="sm danger" onClick={clearBoard}>
            Buida el donut
          </button>
        </div>
      </div>

      <PasteList board={board} apply={(rows, mode) => takeRows(rows, mode)} />

      <LiveScreens doc={doc} update={update} />
    </div>
  );
}

/**
 * A screen for each contestant, and the links that open them.
 *
 * The contestant name in the URL is why these are worth printing rather than
 * describing: `?seat=Ana` is a link you can read out, but it also means
 * renaming a contestant breaks the link you already sent.
 */
function LiveScreens({
  doc,
  update,
}: {
  doc: GameDoc;
  update: Props["update"];
}) {
  const [confirming, setConfirming] = useState(false);

  function playPath(player: string): string {
    const q = new URLSearchParams({
      id: doc.id,
      k: doc.liveKey,
      seat: player,
    });
    return `/play?${q.toString()}`;
  }

  function regenerate() {
    update((d) => ({ ...d, liveKey: newLiveKey() }));
    setConfirming(false);
  }

  const unnamed = doc.boards.some((b) => !b.player.trim());

  return (
    <div class="card">
      <h2>Pantalles en directe</h2>
      <p class="muted">
        Una pantalla per a cada concursant, que segueix la consola del
        presentador en directe: el seu donut en gran, el del rival al costat i
        la pista mentre corre el temps. Les respostes no hi surten mai: només
        les té la pantalla del presentador.
      </p>

      {unnamed ? (
        <p class="error">
          Primer posa nom a tots els concursants, a dalt: l'enllaç de cadascun
          depèn del seu nom.
        </p>
      ) : (
        <ul class="doc-list">
          {doc.boards.map((b) => (
            <li key={b.id} class="bare">
              <ul class="doc-list">
                <CopyLink path={playPath(b.player)} label={b.player} />
              </ul>
            </li>
          ))}
        </ul>
      )}

      <div class="row" style="margin-top:12px">
        {confirming ? (
          <>
            <button class="sm danger" onClick={regenerate}>
              Sí, anul·la els enllaços antics
            </button>
            <button class="sm" onClick={() => setConfirming(false)}>
              Cancel·la
            </button>
          </>
        ) : (
          <button
            class="sm"
            onClick={() => setConfirming(true)}
            title="Crea una clau nova per a la sala"
          >
            Clau nova per a la sala
          </button>
        )}
        <span class="grow" />
        <span class="muted">
          La clau és la part secreta del nom de la sala. Renova-la perquè els
          enllaços que ja has repartit deixin de funcionar.
        </span>
      </div>
    </div>
  );
}
