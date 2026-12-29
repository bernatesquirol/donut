import type { GameDoc } from "../doc/types";
import type { SavedRound } from "../game/match";

/**
 * A *show* is one episode of the programme: two contestants, a running order
 * of games and ad breaks, and a points table at the end.
 *
 * It is written once, in the admin's preparation screen (usually by pasting
 * the script), and saved to the database. During the show the admin keeps a
 * separate `Control` — where we are, who scored what, which wildcards are
 * spent — and from the two of them derives the `Stage` that the big screen
 * and the phones read. Those screens never load the show itself.
 */
export interface Show {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Always two: the left and the right of the stage. */
  players: [string, string];
  /** Games and breaks, in the order they happen. */
  order: OrderItem[];
  settings: ShowSettings;
}

export interface ShowSettings {
  /**
   * The script's donut rule is "en cas d'errar, seguiu jugant": a wrong
   * answer costs the letter but not the turn. Turn this on for the classic
   * rule where any mistake hands the table over.
   */
  donutWrongHandsOver: boolean;
  /** Seconds on each donut clock. */
  donutSeconds: number;
  /**
   * On the big screen, the first contestant on the right. Only where they are
   * drawn: seats, scores and the admin stay as they are.
   */
  swapSides?: boolean;
  /**
   * The big screen stays on the logo, the prova, the time and the contestants,
   * and only the donut and a question to the public change it.
   */
  lightScreen?: boolean;
  /** Points a member of the public gets for each correct answer. */
  publicPoints: number;
  /** How the big screen is fitted to the room's. */
  screen?: ScreenFit;
  /** The session's own sounds; the built-in ones where there is none. */
  cues?: Partial<Record<CueId, CueSound>>;
}

/** What is left free around the big screen, and how big its texts are. */
export interface ScreenFit {
  /** Per cent of the screen's height, or of its width for the sides. */
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** 1 is the normal size. */
  text: number;
}

export const NO_MARGINS: ScreenFit = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  text: 1,
};

export type CueId = "correct" | "wrong" | "warning" | "timeup";

/** A file, if there is one, is in the admin's browser like the songs'. */
export interface CueSound {
  /** A YouTube link. */
  link?: string;
  /** The second to play from. */
  start?: number;
  /** The most it plays for, 0 for all of it. */
  seconds?: number;
}

export type OrderItem = GameItem | BreakItem;

export interface BreakItem {
  type: "break";
  id: string;
  /** "Matalassos" — shown on the big screen as PUBLICITAT · MATALASSOS. */
  label: string;
}

export type GameItem = SpellingGame | SongGame | QuoteGame | DonutGame;

export type GameKind = GameItem["type"];

interface GameBase {
  id: string;
  title: string;
  /** What the presenter says around the questions. Never on a screen. */
  texts?: TextBlock[];
  /**
   * Seconds the public has to answer a question from this prova; 0 is no
   * limit. Missing in sessions saved before it existed: ASK_SECONDS.
   */
  askSeconds?: number;
  /**
   * Seconds a contestant has to answer; 0 is no limit. Not for the donut,
   * which has its own clocks. Missing in older sessions: TURN_SECONDS.
   */
  turnSeconds?: number;
}

export const ASK_SECONDS = 30;
export const TURN_SECONDS = { spelling: 30, quote: 20 };

export interface TextBlock {
  id: string;
  /** Before the questions, or after them. */
  place: "intro" | "outro";
  text: string;
}

/** Picalletres: the host reads a word and its definition; spell it. */
export interface SpellingGame extends GameBase {
  type: "spelling";
  points: number;
  items: SpellingItem[];
}

export interface SpellingItem {
  id: string;
  word: string;
  definition: string;
  /** Which contestant gets it: 0 left, 1 right. Alternates by default. */
  seat: number;
}

/** Endevina la cançó: somebody plays a few seconds of a song; title and artist. */
export interface SongGame extends GameBase {
  type: "song";
  /** For the title. */
  points: number;
  /** For the artist, with the title or without. */
  artistPoints: number;
  items: SongItem[];
}

export interface SongItem {
  id: string;
  title: string;
  artist: string;
  /** Other titles and artists that are right too, separated by ";". */
  titleAlso?: string;
  artistAlso?: string;
  year: string;
  /** The anecdote the host reads after the reveal. */
  blurb: string;
  /** Seconds of the clip to play: the phase it belongs to (7, 3, 1). */
  seconds: number;
  /** A YouTube link, for when there is no file on the admin's machine. */
  link?: string;
  /** The second to play from. */
  start?: number;
}

/** Qui ho ha dit?: a quote and two names. */
export interface QuoteGame extends GameBase {
  type: "quote";
  points: number;
  items: QuoteItem[];
}

export interface QuoteItem {
  id: string;
  quote: string;
  /** Exactly two. */
  options: QuoteOption[];
  /** Index of the right option, or -1 while the script did not say. */
  correct: number;
  seat: number;
}

export interface QuoteOption {
  /** What is shown: "Mercè Rodoreda". */
  label: string;
  /** For the host only, never on the screen: "La mort i la primavera". */
  note: string;
}

/** The final: the alphabet game that the rest of this app is built around. */
export interface DonutGame extends GameBase {
  type: "donut";
  /** Per letter right. */
  points: number;
  doc: GameDoc;
}

export type Seat = 0 | 1;

/** How many times each contestant can ask the public. */
export const WILDCARDS = 3;

/** Seconds on each donut clock, unless the session says otherwise. */
export const DONUT_SECONDS = 240;

export const GAME_LABEL: Record<GameKind, string> = {
  spelling: "Picalletres",
  song: "Endevina la cançó",
  quote: "Qui ho ha dit?",
  donut: "El Donut",
};

// --- the admin's running state ---------------------------------------------

/**
 * Everything the admin has done during the show, saved as it changes so a
 * reloaded admin tab carries on where it was.
 */
export interface Control {
  showId: string;
  /**
   * What the public types to get in, new every time the session starts. Who
   * joined and what they answered is kept under it, so a restart begins with
   * nobody. Empty while the session is closed to the public.
   */
  code: string;
  /** When this game started from zero: tells it from the one before. */
  startedAt?: number;
  /** What the big screen is showing. */
  scene: SceneKind;
  /** Index into `show.order` while `scene` is "game" or "break". */
  step: number;
  /** Per game id. */
  progress: Record<string, GameProgress>;
  /** Hand corrections to the score, per game id, per seat. */
  adjust: Record<string, [number, number]>;
  /** Wildcards spent, per seat. */
  wildcards: [number, number];
  /** Who has made their phone call. Only shown: nothing here depends on it. */
  phoned?: [boolean, boolean];
  /** The question currently put to the public, if any. */
  ask: PublicAsk | null;
  /** Bumped every time a new public question opens. */
  askSeq: number;
  /** The winner card: hidden name until the admin reveals it. */
  winnerRevealed: boolean;
  /** The same for the public's. Absent in a control saved before it existed. */
  publicWinnerRevealed?: boolean;
  /** The contestant's clock, once started. See turn.ts. */
  turn?: TurnClock | null;
}

/** Running while `endsAt` is set; otherwise paused with `left`, or over. */
export interface TurnClock {
  /** The question it is for. */
  key: string;
  /** Server time, 0 while it is not running. */
  endsAt: number;
  /** Milliseconds left while paused, 0 once the time is up. */
  left: number;
}

export type SceneKind =
  "logo" | "lobby" | "game" | "break" | "scores" | "winner" | "publicWinner";

export type GameProgress =
  SpellingProgress | SongProgress | QuoteProgress | DonutProgress;

export type Mark = "open" | "correct" | "wrong";

export interface SpellingProgress {
  type: "spelling";
  index: number;
  /** The questions the per-question arrays below refer to, in order. */
  ids?: string[];
  marks: Mark[];
  /** The word is on the big screen. */
  revealed: boolean;
}

export interface SongProgress {
  type: "song";
  index: number;
  /** The questions the per-question arrays below refer to, in order. */
  ids?: string[];
  results: (SongResult | null)[];
  revealed: boolean;
}

/** What each contestant got right, per seat. */
export interface SongResult {
  title: [boolean, boolean];
  artist: [boolean, boolean];
}

export interface QuoteProgress {
  type: "quote";
  index: number;
  /** The questions the per-question arrays below refer to, in order. */
  ids?: string[];
  /** The option the contestant chose, per item, or -1. */
  chosen: number[];
  revealed: boolean;
}

export interface DonutProgress {
  type: "donut";
  /** Letters right, per seat, as last reported by the console. */
  correct: [number, number];
  /** The donut room, so the big screen can follow the board. */
  room: string;
  /** The round itself, to carry on after a reload or another prova. */
  round?: SavedRound | null;
}

/**
 * A question put to the public — the "comodí del públic", or the donut's own
 * rule of stopping the clock to ask the room.
 */
export interface PublicAsk {
  /** Unique per show, so answers to an old question cannot leak into a new one. */
  id: string;
  kind: AskKind;
  /** Who used the wildcard, -1 for none. */
  seat: number;
  /** The definition, the clue, or the quote. */
  prompt: string;
  /** Donut: "STARTS WITH C". Spelling: "PARAULA 3". */
  heading: string;
  /** Quote: the two names. */
  options: string[];
  /** Kept on the admin side; the stage only gets it at the reveal. */
  expected: AskExpected;
  /**
   * "votes": what the public answered is on the big screen, and not which
   * answer is right — the contestant is still to decide.
   */
  phase: "open" | "closed" | "votes" | "revealed";
  /** The question it is about, so ruling that one reveals this. */
  question?: string;
  /** Counted once, when they are shown. */
  votes?: AskVotes | null;
  /** The time limit it was opened with, 0 for none. */
  seconds?: number;
  /** When answers close, in server time, or 0 for when the admin says. */
  endsAt?: number;
  /** Admin overrides of the automatic marking, by normalised answer key. */
  overrides: Record<string, boolean>;
  /** Set when points have been handed out, so it is never done twice. */
  scored: boolean;
  /** Worked out once, at the reveal. */
  result: AskResult | null;
}

export type AskKind = "spell" | "song" | "quote" | "word";

export interface AskExpected {
  /** spell / word: the word. song: the title. quote: the right name. */
  text: string;
  /** song only. */
  artist: string;
  /** song only: what else is right, as in SongItem. */
  textAlso?: string;
  artistAlso?: string;
  /** quote only: index of the right option. */
  option: number;
}

// --- what the big screen and the phones read -------------------------------

/**
 * Published by the admin on every change. Nothing in here is an answer that
 * has not been revealed: a phone can read this path, so it holds only what
 * the room is allowed to know.
 */
export interface Stage {
  rev: number;
  showId: string;
  /** See Control. Not a secret: it is on the big screen to be typed in. */
  code: string;
  title: string;
  scene: SceneKind;
  players: StagePlayer[];
  /** Draw the second contestant first. */
  swapSides?: boolean;
  /** See ShowSettings.lightScreen. */
  light?: boolean;
  fit?: ScreenFit;
  /** Draw where the margins end, while the admin adjusts them. */
  guide?: boolean;
  /** The game on stage, or null. */
  game: StageGame | null;
  breakLabel: string;
  /** Points per game for the final table. */
  table: { title: string; points: [number, number] }[];
  /** -1 none yet, 2 a draw. Only meaningful in "winner". */
  winner: number;
  winnerRevealed: boolean;
  /** Who it is, the screen reads off the public's points. */
  publicWinnerRevealed: boolean;
  ask: StageAsk | null;
}

export interface StagePlayer {
  name: string;
  total: number;
  wildcardsUsed: number;
  phoned: boolean;
}

export interface StageGame {
  kind: GameKind;
  title: string;
  /** "PARAULA 3 DE 10", "FASE 2 · 3 SEGONS · CANÇÓ 2 DE 4". */
  heading: string;
  /** Seat answering, -1 for both or nobody. */
  seat: number;
  /** Definition or quote. Empty for songs. */
  text: string;
  options: string[];
  /** Per seat, a mark per question that seat has had. */
  marks: [Mark[], Mark[]];
  reveal: StageReveal | null;
  /** The donut room to follow, for the donut. */
  room: string;
  /** The contestant's clock, null while there is none. */
  turn: Pick<TurnClock, "endsAt" | "left"> | null;
}

export interface StageReveal {
  /** The word, the song title, or the right name. */
  answer: string;
  /** A song's artist and year. */
  detail: string;
  /** The song's anecdote. */
  blurb: string;
  /** How it went for the contestant. */
  result: Mark;
  /** Quote: which option is right, and which they chose. */
  correct: number;
  chosen: number;
  /** Song: who got what, "Maria: títol + artista". */
  who?: string[];
}

export interface StageAsk {
  id: string;
  kind: AskKind;
  seat: number;
  heading: string;
  prompt: string;
  options: string[];
  phase: PublicAsk["phase"];
  /** Server time, 0 for no limit. */
  endsAt: number;
  /** Present while they are what is shown. */
  votes: AskVotes | null;
  /** Present once revealed. */
  result: AskResult | null;
}

/** What the public answered, saying nothing about who is right. */
export interface AskVotes {
  total: number;
  /** Quote: votes per option. */
  tally: number[];
  /** The most common answers, for a text question. */
  top: { text: string; count: number }[];
}

export interface AskResult {
  answer: string;
  detail: string;
  total: number;
  correct: number;
  /** Quote: votes per option. */
  tally: number[];
  /** The most common answers, for a text question. */
  top: { text: string; count: number; correct: boolean }[];
}

// --- the public -----------------------------------------------------------

export interface Player {
  name: string;
  joinedAt: number;
  points: number;
}

export interface Answer {
  name: string;
  at: number;
  /** spell / word / song title. */
  text: string;
  /** song only. */
  artist: string;
  /** quote only. */
  option: number;
  /** Written by the admin at the reveal. */
  correct?: boolean;
  points?: number;
}

// --- helpers --------------------------------------------------------------

export function shortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

export function isGame(item: OrderItem | undefined): item is GameItem {
  return !!item && item.type !== "break";
}

export function gamesOf(show: Show): GameItem[] {
  return show.order.filter(isGame);
}

export function defaultSettings(): ShowSettings {
  return {
    donutWrongHandsOver: false,
    donutSeconds: DONUT_SECONDS,
    publicPoints: 1,
    lightScreen: true,
    screen: NO_MARGINS,
  };
}

export function newControl(show: Show, code = ""): Control {
  return {
    showId: show.id,
    code,
    startedAt: Date.now(),
    scene: "lobby",
    step: 0,
    progress: {},
    adjust: {},
    wildcards: [0, 0],
    ask: null,
    askSeq: 0,
    winnerRevealed: false,
    publicWinnerRevealed: false,
  };
}

/**
 * A game's progress, created on first touch.
 *
 * Questions can be added, removed and reordered after the game has been
 * played (a rehearsal, a late fix), so what was ruled is matched to the
 * questions by id here, never by position.
 */
export function progressOf(control: Control, game: GameItem): GameProgress {
  const existing = control.progress[game.id];
  if (existing?.type === "spelling" && game.type === "spelling") {
    const a = align(existing, existing.marks.length, game.items);
    if (!a) return existing;
    return {
      ...existing,
      ids: a.ids,
      index: a.index,
      marks: a.pick(existing.marks, "open"),
      revealed: existing.revealed && !a.lost,
    };
  }
  if (existing?.type === "song" && game.type === "song") {
    const a = align(existing, existing.results.length, game.items);
    if (!a) return existing;
    return {
      ...existing,
      ids: a.ids,
      index: a.index,
      results: a.pick(existing.results, null),
      ...(a.lost ? { revealed: false } : {}),
    };
  }
  if (existing?.type === "quote" && game.type === "quote") {
    const a = align(existing, existing.chosen.length, game.items);
    if (!a) return existing;
    return {
      ...existing,
      ids: a.ids,
      index: a.index,
      chosen: a.pick(existing.chosen, -1),
      revealed: existing.revealed && !a.lost,
    };
  }
  if (existing?.type === "donut" && game.type === "donut") return existing;
  switch (game.type) {
    case "spelling":
      return {
        type: "spelling",
        index: 0,
        ids: game.items.map((it) => it.id),
        marks: game.items.map(() => "open"),
        revealed: false,
      };
    case "song":
      return {
        type: "song",
        index: 0,
        ids: game.items.map((it) => it.id),
        results: game.items.map(() => null),
        revealed: false,
      };
    case "quote":
      return {
        type: "quote",
        index: 0,
        ids: game.items.map((it) => it.id),
        chosen: game.items.map(() => -1),
        revealed: false,
      };
    case "donut":
      return { type: "donut", correct: [0, 0], room: "" };
  }
}

/**
 * How to carry progress over to the questions as they are now, or null when
 * nothing moved. Progress saved before it recorded ids is taken to follow the
 * questions in order.
 */
function align(
  p: { ids?: string[]; index: number },
  length: number,
  items: { id: string }[],
) {
  const ids = items.map((it) => it.id);
  const old = p.ids ?? ids.slice(0, length);
  if (old.length === ids.length && old.every((id, i) => id === ids[i]))
    return null;
  // Past the last question is "the game is over", and stays so.
  const over = p.index >= old.length;
  const at = over ? ids.length : ids.indexOf(old[p.index]);
  return {
    ids,
    index: at < 0 ? Math.min(p.index, ids.length) : at,
    /** The question on the table was removed. */
    lost: at < 0,
    pick: <T>(values: T[], fill: T): T[] =>
      ids.map((id) => values[old.indexOf(id)] ?? fill),
  };
}

/**
 * Firebase drops empty arrays and turns sparse ones into objects, so anything
 * read back from the database goes through here before it is trusted.
 */
export function arr<T>(value: unknown, length = 0, fill?: T): T[] {
  let out: T[] = [];
  if (Array.isArray(value)) out = value as T[];
  else if (value && typeof value === "object") {
    const obj = value as Record<string, T>;
    const n = Math.max(0, ...Object.keys(obj).map((k) => Number(k) + 1));
    out = Array.from({ length: n }, (_, i) => obj[i] as T);
  }
  if (length > out.length && fill !== undefined) {
    out = [...out, ...Array(length - out.length).fill(fill)];
  }
  return out.map((v) => (v === undefined && fill !== undefined ? fill : v));
}
