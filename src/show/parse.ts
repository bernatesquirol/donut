import { applyRows, parseRows } from "../doc/paste";
import { newBoard, newLiveKey, type GameDoc } from "../doc/types";
import {
  defaultSettings,
  shortId,
  type DonutGame,
  type OrderItem,
  type QuoteGame,
  type QuoteItem,
  type QuoteOption,
  type Show,
  type SongGame,
  type SongItem,
  type SpellingGame,
} from "./types";

/**
 * The script, as it was written, into a show.
 *
 * The script is a Word document read out on air, and it is the source of
 * truth: nobody should have to retype it into forms. So this accepts it the
 * way it comes out of Word or a PDF — headings, intro paragraphs, music cues
 * and all — and picks out what it recognises:
 *
 *   PICALLETRES            "1- Esbarzer: Planta arbustiva…"
 *   ENDEVINA LA CANÇÓ      "7 segons" headings, then
 *                          "- Californication - Red Hot Chili Peppers (1999), …"
 *   QUI HO HA DIT?         "- “quote” (Name A o Name B)"
 *   DONUT 1 / DONUT 2      "A - clue (answer)", as the creator already reads
 *   PUBLICITAT - X         an ad break in the running order
 *
 * Bold matters in one place: the script marks the right name of a quote in
 * bold. Plain text loses that, so the admin's paste box reads the clipboard's
 * HTML and writes bold as **this** (`htmlToMarked`), and this file reads the
 * stars. Without them the right option is left unset for the admin to click.
 *
 * Everything unrecognised is ignored, and the preparation screen shows what
 * was understood before anything is saved.
 */

export interface ParseReport {
  show: Show;
  /** Things worth a look before saving. */
  warnings: string[];
}

type Section =
  | { kind: "none" }
  | { kind: "spelling"; game: SpellingGame }
  | { kind: "song"; game: SongGame; seconds: number }
  | { kind: "quote"; game: QuoteGame; lines: string[] }
  | { kind: "donut"; game: DonutGame; board: number; lines: string[][] };

/** Collapse runs of spaces — PDF text justifies headings across the line. */
function squash(line: string): string {
  return line.replace(/[\s\u00a0]+/g, " ").trim();
}

const HEADINGS =
  /^(PICALLETRES|ENDEVINA LA CANCO|QUI HO HA DIT\??|(EL )?DONUT( [12])?|BLOC [AB]|PUBLICITAT\b.*)$/;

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
  }

  for (const raw of lines) {
    if (!raw) continue;
    const k = key(raw);

    if (!showTitle && /^EL DONUT$/.test(k)) {
      showTitle = "El Donut";
      continue;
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
      continue;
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
      order.push(game);
      section = { kind: "spelling", game };
      continue;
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
      order.push(game);
      section = { kind: "song", game, seconds: 7 };
      continue;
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
      order.push(game);
      section = { kind: "quote", game, lines: [] };
      continue;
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
      order.push(game);
      section = { kind: "donut", game, board: -1, lines: [[], []] };
      continue;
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
        order.push(game);
        section = { kind: "donut", game, board: -1, lines: [[], []] };
      }
      section.board = Number(boardHead[1]) - 1;
      continue;
    }

    // Stage directions belong to the presenter, not to a game.
    if (/^SONA\b/.test(k) || /^BLOC\b/.test(k) || /^- .* -$/.test(raw))
      continue;

    // --- content ---------------------------------------------------------
    switch (section.kind) {
      case "spelling":
        readSpelling(section.game, raw);
        break;
      case "song": {
        const phase = /^(\d+)\s*SEGONS?$/.exec(k);
        if (phase) section.seconds = Number(phase[1]);
        else readSong(section.game, raw, section.seconds);
        break;
      }
      case "quote":
        section.lines.push(raw);
        break;
      case "donut":
        if (section.board >= 0) section.lines[section.board].push(raw);
        break;
    }
    // A heading that ends the donut and is not one of ours: the final count.
    if (section.kind === "donut" && /^RECOMPTE\b/.test(k)) close();
  }
  close();

  // Defaults the script never spells out.
  for (const item of order) {
    if (item.type === "spelling") {
      if (item.items.length === 0)
        warnings.push("Picalletres: cap paraula reconeguda.");
      item.items.forEach((it, i) => (it.seat = i % 2));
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

// --- Picalletres -------------------------------------------------------------

/** "1- Esbarzer: Planta arbustiva…" — the number, the word, the definition. */
const SPELLING_LINE = /^(\d{1,2})\s*[-–.)]\s*([^:]{1,60}?)\s*:\s*(.*)$/;

function readSpelling(game: SpellingGame, line: string): void {
  const m = SPELLING_LINE.exec(line);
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
    game.items.push({
      id: shortId("s"),
      title: unstar(loose[1]),
      artist: unstar(loose[2]),
      year: "",
      blurb: "",
      seconds,
    });
    return;
  }
  const last: SongItem | undefined = game.items[game.items.length - 1];
  if (last && !/^[-–•]/.test(line))
    last.blurb = `${last.blurb} ${unstar(line)}`.trim();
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
  // The intro paragraph has no dash and comes first, so it is dropped.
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
      warnings.push(`Qui ho ha dit?: no entenc «${block.slice(0, 50)}…»`);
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
  const text = block.trim();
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
    timeLimit: 180,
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
      const t = node.textContent ?? "";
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
