import { applyRows, parseRows } from "../doc/paste";
import { newBoard, newLiveKey, type GameDoc } from "../doc/types";
import {
  DONUT_SECONDS,
  defaultSettings,
  isGame,
  shortId,
  type DonutGame,
  type GameItem,
  type OrderItem,
  type QuoteGame,
  type QuoteItem,
  type QuoteOption,
  type Show,
  type SongGame,
  type SongItem,
  type SpellingGame,
  type SpellingItem,
  type TextBlock,
} from "./types";

/**
 * The script, as it was written, into a show.
 *
 * The script is a Word document read out on air, and it is the source of
 * truth: nobody should have to retype it into forms. So this accepts it the
 * way it comes out of Word or a PDF — headings, intro paragraphs, music cues
 * and all — and picks out what it recognises:
 *
 *   PICALLETRES            "1- Esbarzer: Planta arbustiva…", or under a
 *                          "BLOC A (ANNA)" heading just "Esbarzer: Planta…"
 *   ENDEVINA LA CANÇÓ      "7 segons" headings, then
 *                          "- Californication - Red Hot Chili Peppers (1999), …"
 *                          with or without the first dash
 *   QUI HO HA DIT?         "- “quote” (Name A o Name B)"
 *   DONUT 1 / DONUT 2      "A - clue (answer)", as the creator already reads
 *   PUBLICITAT - X         an ad break in the running order
 *
 * Bold matters in one place: the script marks the right name of a quote in
 * bold. Plain text loses that, so the admin's paste box reads the clipboard's
 * HTML and writes bold as **this** (`htmlToMarked`), and this file reads the
 * stars. Without them the right option is left unset for the admin to click.
 *
 * Everything else is what the presenter says, and it is kept as text blocks
 * around the questions: before the first one it introduces the game, after
 * the last one it concludes it. Text between two games introduces the next,
 * and whatever follows the last game concludes that. A quote or a song that
 * makes no sense becomes an unfinished question.
 */

export interface ParseReport {
  show: Show;
  /** Things worth a look before saving. */
  warnings: string[];
}

type Section =
  | { kind: "none" }
  | {
      kind: "spelling";
      game: SpellingGame;
      /** Under a BLOC heading, where words need no number. */
      bloc: boolean;
      /** Whose block it is, when its heading names somebody. */
      seat: number | null;
      /** The words have numbers, so a line without one is a wrapped line. */
      numbered: boolean;
    }
  | {
      kind: "song";
      game: SongGame;
      seconds: number;
      /** Under an "N segons" heading, where songs need no dash. */
      phase: boolean;
    }
  | { kind: "quote"; game: QuoteGame; lines: string[] }
  | { kind: "donut"; game: DonutGame; board: number; lines: string[][] };

/** Collapse runs of spaces — PDF text justifies headings across the line. */
function squash(line: string): string {
  return line.replace(/[\s\u00a0]+/g, " ").trim();
}

const HEADINGS =
  /^(PICALLETRES|ENDEVINA LA CANCO|QUI HO HA DIT\??|(EL )?DONUT( [12])?|BLOC [AB]( ?\([^)]*\))?|PUBLICITAT\b.*)$/;

/**
 * A bold heading run straight into the next line's text — "**PICALLETRES**Sona
 * Starsky…" — which is what a heading and a music cue look like when the
 * line break between them was lost on the way.
 */
function splitHeading(line: string): string[] {
  const m = /^\s*\*\*([^*]+)\*\*\s*(\S.*)$/.exec(line);
  if (m && HEADINGS.test(key(m[1]))) return [m[1], m[2]];
  // "BLOC A1- Esbarzer: …"
  const bloc = /^\s*(BLOC [AB])\s*(\d.*)$/i.exec(line);
  if (bloc) return [bloc[1], bloc[2]];
  return [line];
}

/**
 * Word ends a bold run wherever the cursor was, so the space is often inside
 * it: "(**Hector del Mar **o Andrés Montes)". Move such spaces outside the
 * stars, or the " o " between the two names is not there to split on.
 */
function tidyStars(line: string): string {
  return line.replace(/\*\*(\s*)([^*]*?)(\s*)\*\*/g, (_, lead, body, trail) =>
    body ? `${lead}**${body}**${trail}` : `${lead}${trail}`,
  );
}

/** For comparing headings: no accents, no stars, upper case. */
function key(line: string): string {
  return squash(line)
    .replace(/\*\*/g, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase();
}

const unstar = (s: string) => s.replace(/\*\*/g, "").trim();

export function parseScript(
  text: string,
  players: [string, string],
  title = "",
): ParseReport {
  const warnings: string[] = [];
  const order: OrderItem[] = [];
  let section: Section = { kind: "none" };
  let showTitle = title;
  /** Text found outside the games, waiting for the next one. */
  let loose = "";
  /** The block being written, so consecutive lines share it. */
  let block: TextBlock | null = null;
  /** The open game has had a question. */
  let started = false;
  /** And after it, the presenter is talking again. */
  let aside = false;
  /** There was a blank line before this one, and what came before that. */
  let gap = false;
  let before = "";
  /** Words whose contestant the script names; the rest alternate. */
  const seated = new Set<SpellingItem>();

  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(tidyStars)
    .flatMap(splitHeading)
    .map(squash);

  /** Close whatever section is open, pushing its game. */
  function close(): void {
    switch (section.kind) {
      case "quote":
        finishQuotes(section.game, section.lines, warnings);
        break;
      case "donut":
        finishDonut(section.game, section.lines, players);
        break;
    }
    section = { kind: "none" };
    block = null;
    started = aside = false;
  }

  /** Put a new game in the order, introduced by the text before it. */
  function begin<G extends GameItem>(game: G): G {
    order.push(game);
    if (loose) say(game, "intro", loose);
    loose = "";
    block = null;
    return game;
  }

  /** The presenter's words: onto the open block, or a new one. */
  function say(game: GameItem, place: TextBlock["place"], line: string): void {
    const text = unstar(line);
    // A bullet or a page number on its own says nothing.
    if (!/\p{L}/u.test(text)) return;
    if (block?.place === place) {
      block.text = join(block.text, text, gap);
      return;
    }
    block = { id: shortId("t"), place, text };
    (game.texts ??= []).push(block);
  }

  for (const line of lines) {
    if (!line) {
      gap = true;
      continue;
    }
    read(line);
    gap = false;
    before = line;
  }
  close();
  const last = order.filter(isGame).at(-1);
  if (last && loose) say(last, "outro", loose);

  function read(raw: string): void {
    const k = key(raw);

    // The programme's own title, not the final game.
    if (/^EL DONUT$/.test(k) && order.length === 0) {
      showTitle ||= "El Donut";
      return;
    }

    // --- headings --------------------------------------------------------
    if (/^PUBLICITAT\b/.test(k)) {
      close();
      const label = unstar(raw.replace(/^\s*publicitat\s*[-–—:]?\s*/i, ""));
      order.push({
        type: "break",
        id: shortId("brk"),
        label: label || "Publicitat",
      });
      return;
    }
    if (/^PICALLETRES$/.test(k)) {
      close();
      const game: SpellingGame = {
        type: "spelling",
        id: shortId("g"),
        title: "Picalletres",
        points: 1,
        items: [],
      };
      begin(game);
      section = {
        kind: "spelling",
        game,
        bloc: false,
        seat: null,
        numbered: false,
      };
      return;
    }
    if (/^ENDEVINA LA CANCO$/.test(k)) {
      close();
      const game: SongGame = {
        type: "song",
        id: shortId("g"),
        title: "Endevina la cançó",
        points: 1,
        artistPoints: 1,
        items: [],
      };
      begin(game);
      section = { kind: "song", game, seconds: 7, phase: false };
      return;
    }
    if (/^QUI HO HA DIT\??$/.test(k)) {
      close();
      const game: QuoteGame = {
        type: "quote",
        id: shortId("g"),
        title: "Qui ho ha dit?",
        points: 1,
        items: [],
      };
      begin(game);
      section = { kind: "quote", game, lines: [] };
      return;
    }
    if (/^(EL )?DONUT$/.test(k) && order.length > 0) {
      close();
      const game: DonutGame = {
        type: "donut",
        id: shortId("g"),
        title: "El Donut",
        points: 1,
        doc: emptyDoc(showTitle || "El Donut", players),
      };
      begin(game);
      section = { kind: "donut", game, board: -1, lines: [[], []] };
      return;
    }
    // The donut's boards. "DONUT 1" may come without an "EL DONUT" heading.
    const boardHead = /^DONUT ([12])$/.exec(k);
    if (boardHead) {
      if (section.kind !== "donut") {
        close();
        const game: DonutGame = {
          type: "donut",
          id: shortId("g"),
          title: "El Donut",
          points: 1,
          doc: emptyDoc(showTitle || "El Donut", players),
        };
        begin(game);
        section = { kind: "donut", game, board: -1, lines: [[], []] };
      }
      section.board = Number(boardHead[1]) - 1;
      return;
    }

    if (/^BLOC\b/.test(k)) {
      if (section.kind === "spelling") {
        section.bloc = true;
        section.seat = blocSeat(k, players);
        block = null;
      }
      return;
    }
    // The final count is not part of the donut.
    if (section.kind === "donut" && /^RECOMPTE\b/.test(k)) close();

    if (section.kind === "none") {
      if (/\p{L}/u.test(raw)) loose = join(loose, unstar(raw), gap);
      return;
    }

    // --- the presenter ---------------------------------------------------
    const phase = section.kind === "song" && /^(\d+)\s*SEGONS?$/.exec(k);
    if (phase && section.kind === "song") {
      section.seconds = Number(phase[1]);
      section.phase = true;
      return;
    }
    // "Sempre dono pas a la publi": the presenter, even right after a song.
    const handover = /\b(DONO|DONEM) PAS A LA PUBLI/.test(k);
    // The same questions, written without their number or their dash.
    const fresh = gap || /[.!?:)\]"”»*]$/.test(before) || isHeading(before);
    if (section.kind === "spelling" && SPELLING_LINE.test(raw)) {
      section.numbered = true;
    }
    const bare =
      !handover &&
      ((section.kind === "spelling" &&
        section.bloc &&
        !section.numbered &&
        BARE_WORD.test(unstar(raw))) ||
        (section.kind === "song" &&
          section.phase &&
          !/^[-–•]/.test(raw) &&
          (BARE_SONG.test(unstar(raw)) ||
            (fresh && BARE_TITLE.test(unstar(raw))))));
    if (bare || isQuestion(section.kind, raw)) {
      started = true;
      aside = false;
      block = null;
    } else {
      const cue = handover || /^SONA\b/.test(k) || /^- [^"“«()]* -$/.test(raw);
      // A line that is not a question is usually the last one wrapping. It is
      // the presenter again when a finished sentence and a blank line come
      // before it.
      if (started && gap && /[.!?)\]"”»*]$/.test(before)) aside = true;
      if (!started || aside || cue) {
        say(section.game, started ? "outro" : "intro", raw);
        return;
      }
    }

    // --- content ---------------------------------------------------------
    switch (section.kind) {
      case "spelling":
        readSpelling(section.game, raw, bare);
        if (section.seat !== null) {
          const word = section.game.items.at(-1);
          if (word) {
            word.seat = section.seat;
            seated.add(word);
          }
        }
        break;
      case "song":
        readSong(
          section.game,
          bare ? `- ${unstar(raw)}` : raw,
          section.seconds,
        );
        break;
      case "quote":
        section.lines.push(raw);
        break;
      case "donut":
        if (section.board >= 0) section.lines[section.board].push(raw);
        else say(section.game, "intro", raw);
        break;
    }
  }

  // Defaults the script never spells out.
  for (const item of order) {
    if (item.type === "spelling") {
      if (item.items.length === 0)
        warnings.push("Picalletres: cap paraula reconeguda.");
      item.items.forEach((it, i) => {
        if (!seated.has(it)) it.seat = i % 2;
      });
    }
    if (item.type === "song") {
      if (item.items.length === 0)
        warnings.push("Endevina la cançó: cap cançó reconeguda.");
      for (const s of item.items) {
        if (!s.artist)
          warnings.push(`Cançó "${s.title}": no hi trobo l'artista.`);
      }
    }
    if (item.type === "quote") item.items.forEach((it, i) => (it.seat = i % 2));
  }
  if (!order.some((i) => i.type !== "break")) {
    warnings.push(
      "No he reconegut cap prova. Els títols han de ser com al guió (PICALLETRES, ENDEVINA LA CANÇÓ…).",
    );
  }

  const now = new Date().toISOString();
  return {
    show: {
      id: shortId("show"),
      title: showTitle || "El Donut",
      createdAt: now,
      updatedAt: now,
      players,
      order,
      settings: defaultSettings(),
    },
    warnings,
  };
}

/** Does this line open a question of its game, rather than carry one on? */
function isQuestion(kind: GameItem["type"], line: string): boolean {
  switch (kind) {
    case "spelling":
      return SPELLING_LINE.test(line);
    case "song":
      return /^[-–•]\s*\S/.test(line) && !/ -$/.test(line);
    case "quote":
      return /^[-–•·]\s*\S/.test(line) || /^(\*\*)?["“«]/.test(line);
    case "donut":
      return /^(\*\*)?\p{L}{1,2}(\*\*)?\s*[-–—.:)\]]\s*\S/u.test(line);
  }
}

const isHeading = (line: string) =>
  HEADINGS.test(key(line)) || /^\d+\s*SEGONS?$/.test(key(line));

/**
 * "BLOC A (ANNA)" is Anna's, whichever side she is on. A name that is not a
 * contestant's goes by the letter, and a block with no name is nobody's.
 */
function blocSeat(heading: string, players: [string, string]): number | null {
  const m = /^BLOC ([AB])\s*\(([^)]+)\)/.exec(heading);
  if (!m) return null;
  const named = players.findIndex((p) => key(p) === m[2].trim());
  return named >= 0 ? named : m[1] === "A" ? 0 : 1;
}

/** One more line of prose: a new paragraph, a new line, or the same one. */
function join(text: string, line: string, gap: boolean): string {
  if (!text) return line;
  if (gap) return `${text}\n\n${line}`;
  // A music cue is a line of its own, whatever it ends in.
  const cue = /^sona\b/i;
  const apart =
    /[.!?:;)"”»]$/.test(text) ||
    cue.test(line) ||
    cue.test(text.slice(text.lastIndexOf("\n") + 1));
  return text + (apart ? "\n" : " ") + line;
}

// --- Picalletres -------------------------------------------------------------

/** "1- Esbarzer: Planta arbustiva…" — the number, the word, the definition. */
const SPELLING_LINE = /^(\d{1,2})\s*[-–.)]\s*([^:]{1,60}?)\s*:\s*(.*)$/;

/** "Esbarzer: Planta arbustiva…" — one capitalised word, under a BLOC. */
const BARE_WORD = /^()(\p{Lu}[\p{L}\p{M}·.'’-]*)\s*:\s*(.*)$/u;

function readSpelling(game: SpellingGame, line: string, bare: boolean): void {
  const m = bare ? BARE_WORD.exec(unstar(line)) : SPELLING_LINE.exec(line);
  if (m) {
    game.items.push({
      id: shortId("w"),
      word: unstar(m[2]),
      definition: unstar(m[3]),
      seat: 0,
    });
    return;
  }
  // A definition that wrapped onto the next line. The intro paragraph comes
  // before the first word, so it never lands here.
  const last = game.items[game.items.length - 1];
  if (last) last.definition = `${last.definition} ${unstar(line)}`.trim();
}

// --- Endevina la cançó -------------------------------------------------------

/**
 * "- Californication - Red Hot Chili Peppers (1999), cançó sobre…"
 * "- It’s my life- de Bon Jovi (2000), Himne vitalista…"
 * "- In Too Deep - Sum 41 (2009) - una d’aquelles cançons…"
 */
const SONG_LINE =
  /^[-–•]\s*(.+?)\s*[-–]\s+(?:de\s+)?(.+?)\s*\((\d{4})\)\s*[,.\-–:]?\s*(.*)$/i;

/** "Hung Up - Madonna (2005), …", under an "N segons" heading. */
const BARE_SONG = /^\S.{0,80}?\s*[-–]\s+[^()]{1,60}\(\d{4}\)/;
/** "Bola de Drac - la sintonia de TV3…": no year to be sure by. */
const BARE_TITLE = /^[^\s\p{Ll}].{0,80}?\s+[-–]\s+\S/u;

/** A description where the artist should be: "la sintonia de TV3 que va…" */
const isDescription = (s: string) =>
  /^\p{Ll}/u.test(s) && s.split(" ").length > 3;

function readSong(game: SongGame, line: string, seconds: number): void {
  const m = SONG_LINE.exec(line);
  if (m) {
    game.items.push({
      id: shortId("s"),
      title: unstar(m[1]),
      artist: unstar(m[2]).replace(/^de\s+/i, ""),
      year: m[3],
      blurb: capitalise(unstar(m[4]).replace(/^[\s,.\-–:]+/, "")),
      seconds,
    });
    return;
  }
  // No year: "- Title - Artist".
  const loose = /^[-–•]\s*(.+?)\s*[-–]\s+(?:de\s+)?(.+)$/.exec(line);
  if (loose) {
    const rest = unstar(loose[2]);
    const described = isDescription(rest);
    game.items.push({
      id: shortId("s"),
      title: unstar(loose[1]),
      artist: described ? "" : rest,
      year: "",
      blurb: described ? capitalise(rest) : "",
      seconds,
    });
    return;
  }
  if (/^[-–•]\s*\S/.test(line)) {
    // A song with no artist to be found; the empty field is flagged.
    game.items.push({
      id: shortId("s"),
      title: unstar(line.replace(/^[-–•]\s*/, "")),
      artist: "",
      year: "",
      blurb: "",
      seconds,
    });
    return;
  }
  const last: SongItem | undefined = game.items[game.items.length - 1];
  if (last) last.blurb = `${last.blurb} ${unstar(line)}`.trim();
}

function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// --- Qui ho ha dit? ----------------------------------------------------------

function finishQuotes(
  game: QuoteGame,
  lines: string[],
  warnings: string[],
): void {
  // Each quote starts with a dash; anything else is the line above wrapping.
  // The intro paragraph has no dash and comes first, so read() has already kept it.
  const blocks: string[] = [];
  for (const line of lines) {
    // A dash, or — when a Word bullet list lost its bullets — the opening
    // quotation mark.
    if (/^[-–•·]\s*\S/.test(line)) blocks.push(line.replace(/^[-–•·]\s*/, ""));
    else if (/^(\*\*)?["“«]/.test(line)) blocks.push(line);
    else if (blocks.length) blocks[blocks.length - 1] += ` ${line}`;
  }

  for (const block of blocks) {
    const item = readQuote(block);
    if (!item) {
      const text = unstar(block);
      warnings.push(
        `Qui ho ha dit?: no hi trobo les dues opcions a «${text.slice(0, 50)}…» — l'he deixada a la prova perquè l'acabis.`,
      );
      game.items.push({
        id: shortId("q"),
        quote: text,
        options: [
          { label: "", note: "" },
          { label: "", note: "" },
        ],
        correct: -1,
        seat: 0,
      });
      continue;
    }
    if (item.correct < 0) {
      warnings.push(
        `Qui ho ha dit?: no sé quina és la bona per «${item.quote.slice(0, 40)}…» — marca-la.`,
      );
    }
    game.items.push(item);
  }
}

/** The options are the last top-level bracket group: "(A o B)". */
function readQuote(block: string): QuoteItem | null {
  // Stray stars, bullets and full stops after the bracket are not a reason
  // to give up on the quote.
  const text = block.replace(/[\s*.,;\-–•·]+$/, "");
  if (!text.endsWith(")")) return null;

  // Walk back to the "(" that opens the final group, minding nesting —
  // "(Teresa Clarís (ventdelpla) o Eulàlia Montsolís (nissaga de poder))".
  let depth = 0;
  let open = -1;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ")") depth++;
    else if (text[i] === "(") {
      depth--;
      if (depth === 0) {
        open = i;
        break;
      }
    }
  }
  if (open < 0) return null;

  // Stars can straddle the bracket: "(Willy Wonka o **Forrest Gump)**".
  const quote = unstar(text.slice(0, open))
    .replace(/^["“”«]+|["“”»]+$/g, "")
    .trim();
  const inner = text.slice(open + 1, -1);
  const names = splitTopLevel(inner, /\s+o\s+/);
  if (names.length !== 2 || !quote) return null;

  const options: QuoteOption[] = names.map((n) => {
    const plain = unstar(n);
    const dash = plain.split(/\s+[-–]\s+/);
    return { label: dash[0].trim(), note: dash.slice(1).join(" - ").trim() };
  });
  const bold = names.map((n) => /\*\*/.test(n));
  const correct = bold[0] !== bold[1] ? (bold[0] ? 0 : 1) : -1;

  return { id: shortId("q"), quote, options, correct, seat: 0 };
}

/** Split on `sep` only where no bracket is open. */
function splitTopLevel(text: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  const re = new RegExp(sep.source, "g");
  // Mark positions that are inside brackets.
  const inside: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    inside[i] = depth > 0;
    if (text[i] === ")") depth--;
  }
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (inside[m.index]) continue;
    out.push(text.slice(start, m.index));
    start = m.index + m[0].length;
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

// --- El Donut ----------------------------------------------------------------

function emptyDoc(title: string, players: [string, string]): GameDoc {
  return {
    id: shortId("doc"),
    title,
    updatedAt: new Date().toISOString(),
    timeLimit: DONUT_SECONDS,
    boards: [newBoard(players[0]), newBoard(players[1])],
    liveKey: newLiveKey(),
  };
}

function finishDonut(
  game: DonutGame,
  lines: string[][],
  players: [string, string],
): void {
  game.doc.boards = game.doc.boards.map((board, i) => {
    const text = (lines[i] ?? [])
      .map((l) =>
        unstar(l).replace(/\s*-\s*\((cont[ée]|contiene)[^)]*\)\s*/i, " - "),
      )
      .join("\n");
    const rows = parseRows(text).filter((r) => r.letter);
    const named = { ...board, player: players[i] };
    return rows.length ? applyRows(named, rows, "merge") : named;
  });
}

/** Rename the contestants everywhere they are written into the show. */
export function renamePlayers(show: Show, players: [string, string]): Show {
  return {
    ...show,
    players,
    order: show.order.map((item) =>
      item.type === "donut"
        ? {
            ...item,
            doc: {
              ...item.doc,
              boards: item.doc.boards.map((b, i) => ({
                ...b,
                player: players[i] ?? b.player,
              })),
            },
          }
        : item,
    ),
  };
}

// --- the clipboard -------------------------------------------------------------

/**
 * Clipboard HTML (from Word, Google Docs, a browser) to text with bold as
 * **stars**, so `readQuote` can tell which name the script marked.
 */
export function htmlToMarked(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: string[] = [];

  const BLOCK = /^(P|DIV|LI|H[1-6]|TR|BR|UL|OL|TABLE|SECTION|ARTICLE)$/;

  function isBold(el: Element): boolean {
    if (el.tagName === "B" || el.tagName === "STRONG") {
      // Google Docs wraps everything in <b style="font-weight:normal">.
      const w = (el as HTMLElement).style?.fontWeight;
      return !(w === "normal" || w === "400");
    }
    const w = (el as HTMLElement).style?.fontWeight;
    return w === "bold" || w === "700" || w === "600" || w === "800";
  }

  function walk(node: Node, bold: boolean): void {
    if (node.nodeType === Node.TEXT_NODE) {
      // A line break in the source is just a space, as it is on the page:
      // Word wraps its HTML at 80 columns, through bullets and names alike.
      const t = (node.textContent ?? "").replace(/[ \t\r\n]+/g, " ");
      if (!t) return;
      if (bold && t.trim()) {
        const lead = t.match(/^\s*/)?.[0] ?? "";
        const trail = t.match(/\s*$/)?.[0] ?? "";
        out.push(`${lead}**${t.trim()}**${trail}`);
      } else out.push(t);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.tagName === "STYLE" || el.tagName === "SCRIPT") return;
    if (el.tagName === "BR") {
      out.push("\n");
      return;
    }
    const b = bold || isBold(el);
    const block = BLOCK.test(el.tagName);
    if (block) out.push("\n");
    for (const child of Array.from(el.childNodes)) walk(child, b);
    if (block) out.push("\n");
  }

  walk(doc.body, false);
  return (
    out
      .join("")
      // Adjacent bold runs: "**Forrest** **Gump**" -> "**Forrest Gump**".
      .replace(/\*\*(\s*)\*\*/g, "$1")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}
