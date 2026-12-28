import { shortId, type GameItem, type TextBlock } from "../show/types";
import { Text } from "./ItemsEditor";

type Place = TextBlock["place"];

const LABEL: Record<Place, string> = {
  intro: "Introducció",
  outro: "Tancament",
};

const blocksOf = (game: GameItem, place: Place) =>
  (game.texts ?? []).filter((t) => t.place === place);

/** What is said before the questions of a prova, or after them. */
export function TextBlocks(props: {
  game: GameItem;
  place: Place;
  onChange: (game: GameItem) => void;
}) {
  const { game, place } = props;
  const texts = game.texts ?? [];
  const set = (next: TextBlock[]) => props.onChange({ ...game, texts: next });
  const other: Place = place === "intro" ? "outro" : "intro";

  return (
    <div class="text-blocks">
      {blocksOf(game, place).map((block) => (
        <div key={block.id} class="text-block">
          <div class="row">
            <span class="grow">{LABEL[place]}</span>
            <button
              class="sm"
              onClick={() =>
                set(
                  texts.map((t) =>
                    t.id === block.id ? { ...t, place: other } : t,
                  ),
                )
              }
            >
              {place === "intro" ? "↓ Passa al final" : "↑ Passa al principi"}
            </button>
            <button
              class="sm danger"
              title="Esborra el text"
              onClick={() => {
                if (!block.text.trim() || confirm("Vols esborrar aquest text?"))
                  set(texts.filter((t) => t.id !== block.id));
              }}
            >
              ✕
            </button>
          </div>
          <Text
            multiline
            value={block.text}
            placeholder="Text per llegir…"
            onInput={(text) =>
              set(texts.map((t) => (t.id === block.id ? { ...t, text } : t)))
            }
          />
        </div>
      ))}
      <button
        class="sm"
        onClick={() => set([...texts, { id: shortId("t"), place, text: "" }])}
      >
        + Text {place === "intro" ? "d'introducció" : "de tancament"}
      </button>
    </div>
  );
}

/** The same, to be read out during the show. Open when it is its moment. */
export function ReadOut(props: {
  game: GameItem;
  place: Place;
  open: boolean;
}) {
  const blocks = blocksOf(props.game, props.place).filter((t) => t.text.trim());
  if (blocks.length === 0) return null;
  return (
    <details class="read-out" open={props.open}>
      <summary>{LABEL[props.place]}</summary>
      {blocks.map((t) => (
        <p key={t.id}>{t.text}</p>
      ))}
    </details>
  );
}
