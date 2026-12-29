/**
 * The authored document a match is built from.
 *
 * A donut document is a pair of *boards*, one per contestant: a clue and an
 * answer for every letter of the alphabet. The scene draws each board as a
 * ring — the "donut" — and `src/game/match.ts` walks it.
 *
 * Two boards rather than one shared board because the contestants take turns
 * on the same clock: if they answered the same clues, the second one would
 * simply have heard the first one's answers.
 *
 * `parseDoc` is deliberately forgiving. A published document may have been
 * written by an older build, and a board that is missing half its letters is
 * still a board worth opening — the game skips letters with no clue rather
 * than refusing to start.
 */
export interface GameDoc {
  /** Storage identity. Stable for the life of the document. */
  id: string;
  title: string;
  /** ISO timestamp, rewritten on every save. */
  updatedAt: string;
  /**
   * Seconds on each contestant's clock. 0 means "unset" and falls back to
   * `DEFAULT_TIME_LIMIT`, which is what a document authored before this field
   * existed reads as. `config.game.timeLimit` overrides it either way.
   */
  timeLimit: number;
  /** One per contestant. The game plays the first two. */
  boards: Board[];
  /**
   * Secret half of the live room name, so a round in progress is not readable
   * — or writable — by anyone who merely knows the document id.
   *
   * The id is not a secret: it is in every published share link and in the
   * catalogue. This is, which is what makes the room path unguessable without
   * database rules to enforce it. Regenerate it in the creator to lock out
   * links you have already handed out.
   */
  liveKey: string;
}

export interface Board {
  id: string;
  /** Contestant name, shown in the middle of their donut. */
  player: string;
  entries: Entry[];
}

export interface Entry {
  id: string;
  /** A single upper-case character. Duplicates are allowed but pointless. */
  letter: string;
  /**
   * The answer *contains* the letter instead of starting with it — the
   * standard escape hatch for letters no useful word begins with. Shown to
   * the host so they read out the right form of the question.
   */
  contains: boolean;
  /** What the host reads aloud. */
  clue: string;
  /** What counts as right. The host judges; this is their crib. */
  answer: string;
}

/** The letters a new board is built from. */
export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** How many contestants a match seats. Two donuts, two clocks. */
export const SEATS = 2;

/** Seconds per contestant for a document that does not say. */
export const DEFAULT_TIME_LIMIT = 240;

/** Short, URL-safe, collision-resistant enough for hand-authored documents. */
function shortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

/**
 * A fresh live-room secret. 10 base-36 characters from `crypto`, which is
 * roughly 51 bits — enough that guessing one is not a strategy.
 */
export function newLiveKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 10);
}

export function newEntry(letter: string, clue = "", answer = ""): Entry {
  return {
    id: shortId("e"),
    letter: normaliseLetter(letter),
    contains: false,
    clue,
    answer,
  };
}

/** A board with every letter present and no clues written yet. */
export function newBoard(player: string, alphabet = ALPHABET): Board {
  return {
    id: shortId("b"),
    player,
    entries: [...alphabet].map((letter) => newEntry(letter)),
  };
}

export function newDoc(title = "Sense títol"): GameDoc {
  return {
    id: shortId("doc"),
    title,
    updatedAt: new Date().toISOString(),
    timeLimit: DEFAULT_TIME_LIMIT,
    boards: [newBoard("Concursant 1"), newBoard("Concursant 2")],
    liveKey: newLiveKey(),
  };
}

/**
 * The board a seat plays. Always returns something: a document with one board
 * — or none — still opens, it just has an empty donut opposite.
 */
export function boardAt(doc: GameDoc, seat: number): Board {
  return doc.boards[seat] ?? newBoard(`Concursant ${seat + 1}`);
}

/** An entry with no clue cannot be asked, so the game steps over it. */
export function isPlayable(entry: Entry): boolean {
  return entry.clue.trim().length > 0;
}

/** How much of a board is actually ready to play. */
export function boardProgress(board: Board): { done: number; total: number } {
  return {
    done: board.entries.filter(isPlayable).length,
    total: board.entries.length,
  };
}

/**
 * Seconds each contestant gets. The config override wins when it is set,
 * because its whole purpose is to shorten an already-published round from the
 * URL; otherwise the document decides, and `DEFAULT_TIME_LIMIT` catches a
 * document written before the field existed.
 */
export function timeLimitOf(doc: GameDoc, override = 0): number {
  if (override > 0) return override;
  return doc.timeLimit > 0 ? doc.timeLimit : DEFAULT_TIME_LIMIT;
}

/** How the host should phrase the question for an entry. */
export function prompt(entry: Entry): string {
  return entry.contains
    ? `Conté la ${entry.letter}`
    : `Comença per ${entry.letter}`;
}

/**
 * The clue as it is read out: when the letter is inside the answer, that comes
 * first — unless whoever wrote the clue already said so.
 */
export function spokenClue(entry: Entry): string {
  const clue = entry.clue.trim();
  return entry.contains && !/^\W*cont[eé]/i.test(clue)
    ? `${prompt(entry)}. ${clue}`
    : clue;
}

function normaliseLetter(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  // One glyph, not one UTF-16 unit, so a letter outside the BMP survives.
  return [...text][0] ?? "?";
}

/**
 * Coerce anything that arrived from storage, a URL or an imported file into a
 * usable document. Only a non-object throws.
 */
export function parseDoc(raw: unknown): GameDoc {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Aquest fitxer no és un document d'El Donut.");
  }
  const src = raw as Partial<GameDoc>;
  const boards = Array.isArray(src.boards) ? src.boards : [];
  const limit = Number(src.timeLimit);

  return {
    id: typeof src.id === "string" && src.id ? src.id : shortId("doc"),
    title: typeof src.title === "string" ? src.title : "",
    updatedAt:
      typeof src.updatedAt === "string"
        ? src.updatedAt
        : new Date().toISOString(),
    timeLimit: Number.isFinite(limit) && limit > 0 ? Math.round(limit) : 0,
    // Seats are positional, so both are materialised even if the file has
    // fewer: the game and the editor can then index them without guarding.
    boards: Array.from({ length: Math.max(SEATS, boards.length) }, (_, i) =>
      i < boards.length
        ? parseBoard(boards[i], i)
        : newBoard(`Concursant ${i + 1}`),
    ),
    // Minted on read for a document written before live screens existed,
    // which is the same as never having shared a room.
    liveKey:
      typeof src.liveKey === "string" && src.liveKey
        ? src.liveKey
        : newLiveKey(),
  };
}

function parseBoard(raw: unknown, seat: number): Board {
  const src = (
    typeof raw === "object" && raw !== null ? raw : {}
  ) as Partial<Board>;
  const entries = Array.isArray(src.entries) ? src.entries : [];
  return {
    id: typeof src.id === "string" && src.id ? src.id : shortId("b"),
    player:
      typeof src.player === "string" && src.player.trim()
        ? src.player
        : `Concursant ${seat + 1}`,
    entries: entries.length ? entries.map(parseEntry) : newBoard("").entries,
  };
}

function parseEntry(raw: unknown): Entry {
  const src = (
    typeof raw === "object" && raw !== null ? raw : {}
  ) as Partial<Entry>;
  return {
    id: typeof src.id === "string" && src.id ? src.id : shortId("e"),
    letter: normaliseLetter(src.letter),
    contains: src.contains === true,
    clue: typeof src.clue === "string" ? src.clue : "",
    answer: typeof src.answer === "string" ? src.answer : "",
  };
}

/** Filename-safe slug of a document's title, for exports. */
export function slugify(doc: GameDoc): string {
  return (
    doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "donut-doc"
  );
}

/**
 * A playable document to show on a fresh clone, so `npm run dev` is a game
 * and not an empty form. Not persisted: saving it in the creator is what
 * gives it an identity of its own.
 */
export function starterDoc(): GameDoc {
  return {
    ...newDoc("El Donut — ronda de mostra"),
    timeLimit: DEFAULT_TIME_LIMIT,
    liveKey: newLiveKey(),
    boards: [
      board("Concursant 1", STARTER_A),
      board("Concursant 2", STARTER_B),
    ],
  };
}

/** `[letter, clue, answer]`, or a 4th `true` for a contains-the-letter clue. */
type Row = [string, string, string, boolean?];

function board(player: string, rows: Row[]): Board {
  return {
    id: shortId("b"),
    player,
    entries: rows.map(([letter, clue, answer, contains]) => ({
      ...newEntry(letter, clue, answer),
      contains: contains === true,
    })),
  };
}

const STARTER_A: Row[] = [
  ["A", "Insecte que fa mel.", "Abella"],
  ["B", "Vehicle de dues rodes que es mou pedalant.", "Bicicleta"],
  ["C", "Animal del desert amb gepa.", "Camell"],
  ["D", "Cadascuna de les peces blanques que tenim a la boca.", "Dent"],
  ["E", "L'animal terrestre més gros, i té trompa.", "Elefant"],
  ["F", "Estri que separa les impureses d'un líquid.", "Filtre"],
  ["G", "El més gros dels grans simis.", "Goril·la"],
  ["H", "Estació més freda de l'any.", "Hivern"],
  ["I", "Tros de terra envoltat d'aigua.", "Illa"],
  ["J", "Lloc on es cultiven flors i plantes per gaudir-ne.", "Jardí"],
  ["K", "Fruita de pell peluda i polpa verda.", "Kiwi"],
  ["L", "Felí amb cabellera, rei de la selva.", "Lleó"],
  ["M", "Pedra que esculpien els artistes a Carrara.", "Marbre"],
  ["N", "Obra llarga de ficció en prosa.", "Novel·la"],
  ["O", "Camí que segueix un planeta al voltant del Sol.", "Òrbita"],
  ["P", "Au de l'Antàrtida que no vola, però neda molt bé.", "Pingüí"],
  ["Q", "Grup de quatre músics.", "Quartet"],
  ["R", "Aparell que marca les hores.", "Rellotge"],
  ["S", "Estrella al voltant de la qual gira la Terra.", "Sol"],
  ["T", "Figura de tres costats.", "Triangle"],
  ["U", "Cavall mític amb una sola banya.", "Unicorn"],
  ["V", "Muntanya que treu lava.", "Volcà"],
  [
    "W",
    "Esport aquàtic semblant a l'handbol que es juga en una piscina.",
    "Waterpolo",
  ],
  ["X", "Gas que és una cinquena part de l'aire que respirem.", "Oxigen", true],
  ["Y", "Estat dels Estats Units amb el parc de Yellowstone.", "Wyoming", true],
  ["Z", "Animal africà de ratlles blanques i negres.", "Zebra"],
];

const STARTER_B: Row[] = [
  ["A", "Continent on hi ha el desert del Sàhara.", "Àfrica"],
  ["B", "Instrument que mesura la pressió de l'aire.", "Baròmetre"],
  ["C", "Animal que porta la casa a l'esquena i treu banya.", "Cargol"],
  ["D", "Dia que ve després de dilluns.", "Dimarts"],
  ["E", "Línia imaginària que parteix la Terra en dos hemisferis.", "Equador"],
  ["F", "L'os més llarg del cos humà.", "Fèmur"],
  ["G", "Riu de gel que baixa molt a poc a poc.", "Glacera"],
  [
    "H",
    "Aeronau que s'enlaira en vertical amb grans pales giratòries.",
    "Helicòpter",
  ],
  ["I", "País europeu en forma de bota.", "Itàlia"],
  ["J", "El planeta més gros del sistema solar.", "Júpiter"],
  ["K", "Salsa de tomàquet que es posa a les patates fregides.", "Ketchup"],
  ["L", "Satèl·lit natural de la Terra.", "Lluna"],
  ["M", "Imatge feta de moltes peces petites de colors.", "Mosaic"],
  ["N", "Punt cardinal oposat al sud.", "Nord"],
  ["O", "Líquid que s'obté de les olives.", "Oli"],
  ["P", "Figura plana i tancada de costats rectes.", "Polígon"],
  [
    "Q",
    "Ciència que estudia les substàncies i les seves reaccions.",
    "Química",
  ],
  ["R", "Embarcació plana feta de troncs lligats.", "Rai"],
  ["S", "Condiment blanc que s'extreu del mar.", "Sal"],
  ["T", "Onada gegant provocada per un terratrèmol.", "Tsunami"],
  ["U", "Tot el que existeix.", "Univers"],
  ["V", "Segon planeta més proper al Sol.", "Venus"],
  ["W", "Aiguardent escocès que envelleix en botes.", "Whisky"],
  ["X", "Vehicle amb conductor que es lloga per a un trajecte.", "Taxi", true],
  [
    "Y",
    "Ciutat dels gratacels i de l'Estàtua de la Llibertat.",
    "Nova York",
    true,
  ],
  ["Z", "Nombre que no val res.", "Zero"],
];
