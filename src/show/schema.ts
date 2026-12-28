import { newDoc } from "../doc/types";
import {
  ASK_SECONDS,
  GAME_LABEL,
  shortId,
  TURN_SECONDS,
  type GameItem,
  type GameKind,
  type Show,
} from "./types";

/**
 * What each prova is made of, as JSON Schema.
 *
 * The preparation screen draws its editor from these, so a new field on a
 * question is an entry here (and in the type in types.ts), with no form to
 * write. `settings` are the fields of the game itself; `item` is one
 * question, or for the donut one letter of a board.
 *
 * It is the plain JSON Schema vocabulary plus a few keys of our own:
 *   x-widget  how to draw it, when the type is not enough
 *   x-next    what a new question takes from the one before it
 *   x-width   CSS width of its column
 *   x-under   drawn under this other field instead of in a column of its own
 */
export interface FieldSchema {
  type: "string" | "integer" | "boolean" | "array";
  title: string;
  description?: string;
  default: unknown;
  minimum?: number;
  "x-widget"?: "seat" | "letter" | "options" | "hidden";
  "x-next"?: "same" | "alternate";
  "x-width"?: string;
  "x-under"?: string;
}

export interface ObjectSchema {
  type: "object";
  properties: Record<string, FieldSchema>;
  /** Left empty, the question is flagged as unfinished. */
  required: string[];
}

export interface ProvaSchema {
  /** "paraula", for the buttons: "+ Afegeix una paraula". */
  noun: string;
  settings: ObjectSchema;
  item: ObjectSchema;
}

const TITLE: FieldSchema = {
  type: "string",
  title: "Títol a la pantalla",
  default: "",
};

const points = (title: string): FieldSchema => ({
  type: "integer",
  title,
  minimum: 0,
  default: 1,
});

const askSeconds: FieldSchema = {
  type: "integer",
  title: "Segons per respondre el públic",
  description: "Compte enrere als mòbils i a la pantalla gran. 0: sense límit.",
  minimum: 0,
  default: ASK_SECONDS,
};

const turnSeconds = (seconds: number, description: string): FieldSchema => ({
  type: "integer",
  title: "Segons per respondre el concursant",
  description: `${description} 0: sense límit.`,
  minimum: 0,
  default: seconds,
});

const STARTED = "Engega el temps des de Directe quan acabis de llegir.";

const also = (under: string, what: string): FieldSchema => ({
  type: "string",
  title: "També val",
  description: `${what}, separats per ;`,
  default: "",
  "x-under": under,
});

const SEAT: FieldSchema = {
  type: "integer",
  title: "Qui",
  default: 0,
  "x-widget": "seat",
  "x-next": "alternate",
  "x-width": "130px",
};

export const SCHEMAS: Record<GameKind, ProvaSchema> = {
  spelling: {
    noun: "paraula",
    settings: {
      type: "object",
      properties: {
        title: TITLE,
        points: points("Punts per paraula"),
        turnSeconds: turnSeconds(TURN_SECONDS.spelling, STARTED),
        askSeconds,
      },
      required: [],
    },
    item: {
      type: "object",
      properties: {
        word: {
          type: "string",
          title: "Paraula",
          default: "",
          "x-width": "24%",
        },
        definition: {
          type: "string",
          title: "Definició",
          default: "",
        },
        seat: SEAT,
      },
      required: ["word", "definition"],
    },
  },
  song: {
    noun: "cançó",
    settings: {
      type: "object",
      properties: {
        title: TITLE,
        points: points("Punts pel títol"),
        artistPoints: points("Punts extra per l'artista"),
        turnSeconds: turnSeconds(TURN_SECONDS.song, "Comença quan algú pica."),
        askSeconds,
      },
      required: [],
    },
    item: {
      type: "object",
      properties: {
        seconds: {
          type: "integer",
          title: "Màx. seg.",
          description: "Segons que sona com a màxim: 7, 3 o 1 segons la fase.",
          minimum: 0,
          default: 7,
          "x-next": "same",
          "x-width": "64px",
        },
        title: { type: "string", title: "Títol", default: "" },
        titleAlso: also("title", "Altres títols que també són bons"),
        artist: { type: "string", title: "Artista", default: "" },
        artistAlso: also("artist", "Altres artistes que també són bons"),
        year: {
          type: "string",
          title: "Any",
          default: "",
          "x-width": "64px",
        },
        blurb: {
          type: "string",
          title: "Anècdota",
          default: "",
          "x-width": "26%",
        },
        link: {
          type: "string",
          title: "YouTube",
          description: "Enganxa l'enllaç del vídeo.",
          default: "",
          "x-width": "17%",
        },
        start: {
          type: "integer",
          title: "comença al segon",
          description: "Des d'on sona, tant el vídeo com el fitxer.",
          minimum: 0,
          default: 0,
          "x-under": "link",
        },
      },
      required: ["title", "artist"],
    },
  },
  quote: {
    noun: "frase",
    settings: {
      type: "object",
      properties: {
        title: TITLE,
        points: points("Punts per encert"),
        turnSeconds: turnSeconds(TURN_SECONDS.quote, STARTED),
        askSeconds,
      },
      required: [],
    },
    item: {
      type: "object",
      properties: {
        quote: {
          type: "string",
          title: "Frase",
          default: "",
        },
        options: {
          type: "array",
          title: "Opcions",
          description: "Marca amb el botó rodó quina de les dues és la bona.",
          default: [
            { label: "", note: "" },
            { label: "", note: "" },
          ],
          "x-widget": "options",
          "x-width": "42%",
        },
        // Drawn by the options widget: the index of the right one.
        correct: {
          type: "integer",
          title: "Bona",
          minimum: 0,
          default: -1,
          "x-widget": "hidden",
        },
        seat: SEAT,
      },
      required: ["quote", "options", "correct"],
    },
  },
  donut: {
    noun: "lletra",
    settings: {
      type: "object",
      properties: {
        title: TITLE,
        points: points("Punts per lletra"),
        askSeconds,
      },
      required: [],
    },
    item: {
      type: "object",
      properties: {
        letter: {
          type: "string",
          title: "Lletra",
          default: "?",
          "x-widget": "letter",
          "x-width": "60px",
        },
        clue: {
          type: "string",
          title: "Pista",
          description: "Una lletra sense pista queda fora de joc.",
          default: "",
        },
        answer: {
          type: "string",
          title: "Resposta",
          default: "",
          "x-width": "22%",
        },
        contains: {
          type: "boolean",
          title: "conté la lletra",
          description: "La resposta conté la lletra en lloc de començar-hi.",
          default: false,
          "x-under": "answer",
        },
      },
      required: ["clue", "answer"],
    },
  },
};

/** Anything with an id whose other fields a schema describes. */
export interface Item {
  id: string;
}

export function field(value: object, name: string): unknown {
  return (value as Record<string, unknown>)[name];
}

/** The defaults of a schema, as a fresh object. */
function defaults(schema: ObjectSchema): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(schema.properties).map(([name, f]) => [
      name,
      structuredClone(f.default),
    ]),
  );
}

/** A blank question, following on from the one before it. */
export function newItem<T extends Item>(schema: ObjectSchema, prev?: T): T {
  const out = defaults(schema);
  if (prev) {
    for (const [name, f] of Object.entries(schema.properties)) {
      if (f["x-next"] === "same") out[name] = field(prev, name);
      if (f["x-next"] === "alternate") out[name] = field(prev, name) ? 0 : 1;
    }
  }
  return { ...out, id: shortId("i") } as unknown as T;
}

/** The titles of the required fields that are still empty. */
export function missing(schema: ObjectSchema, item: Item): string[] {
  return schema.required
    .filter((name) => {
      const v = field(item, name);
      if (Array.isArray(v))
        return v.some((o: { label?: string }) => !o?.label?.trim());
      if (typeof v === "number")
        return v < (schema.properties[name].minimum ?? -Infinity);
      return typeof v !== "string" || !v.trim();
    })
    .map((name) => schema.properties[name].title);
}

/** An empty prova of a kind, ready to be filled in. */
export function newGame(type: GameKind, show: Show): GameItem {
  const base = {
    ...defaults(SCHEMAS[type].settings),
    type,
    id: shortId("g"),
    title: GAME_LABEL[type],
  };
  if (type !== "donut") return { ...base, items: [] } as unknown as GameItem;
  const doc = newDoc(show.title);
  return {
    ...base,
    doc: {
      ...doc,
      boards: doc.boards.map((b, i) => ({ ...b, player: show.players[i] })),
    },
  } as unknown as GameItem;
}
