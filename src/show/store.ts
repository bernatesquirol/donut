import { paths, type Current, type Db } from "./db";
import {
  DONUT_SECONDS,
  NO_MARGINS,
  shortId,
  WILDCARDS,
  type Control,
  type GameItem,
  type GameProgress,
  type Show,
  type SongResult,
  type Stage,
} from "./types";

/**
 * Shows, controls and stages go into the database as JSON strings.
 *
 * Realtime Database drops empty arrays, turns sparse ones into objects and
 * refuses some characters in keys — all of which a show is full of (marks,
 * overrides keyed by answer text). A string goes in and comes out exactly as
 * it was. The public's players and answers are flat objects and stay native,
 * so the database can count and merge them.
 */

interface Stored {
  title: string;
  updatedAt: string;
  json: string;
}

export interface ShowSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export async function saveShow(db: Db, show: Show): Promise<void> {
  const stored: Stored = {
    title: show.title,
    updatedAt: show.updatedAt,
    json: JSON.stringify(show),
  };
  await db.set(paths.show(show.id), stored);
}

export async function loadShow(db: Db, id: string): Promise<Show | null> {
  const stored = await db.get<Stored>(paths.show(id));
  return stored?.json ? upgrade(JSON.parse(stored.json) as Show) : null;
}

/** Follow a show as saved. */
export function followShow(
  db: Db,
  id: string,
  cb: (show: Show | null) => void,
): () => void {
  return db.on<Stored>(paths.show(id), (stored) =>
    cb(stored?.json ? upgrade(JSON.parse(stored.json) as Show) : null),
  );
}

/**
 * Shows saved while loose text was a list of lines, `unread`, or while a donut
 * clock was three minutes: those without the big screen's margins yet.
 */
export function upgrade(show: Show): Show {
  const { settings } = show;
  return {
    ...show,
    settings: settings.screen
      ? settings
      : {
          ...settings,
          donutSeconds:
            settings.donutSeconds === 180
              ? DONUT_SECONDS
              : settings.donutSeconds,
          screen: NO_MARGINS,
        },
    order: show.order.map((item) => {
      if (!("unread" in item)) return item;
      const { unread, ...rest } = item as GameItem & { unread?: string[] };
      if (!unread?.length) return rest as GameItem;
      const text = unread.join("\n");
      return {
        ...rest,
        texts: [
          ...(rest.texts ?? []),
          { id: shortId("t"), place: "intro", text },
        ],
      } as GameItem;
    }),
  };
}

export async function deleteShow(db: Db, id: string): Promise<void> {
  await db.remove(paths.show(id));
  await db.remove(paths.photos(id));
  await db.remove(paths.originals(id));
  await db.remove(paths.cues(id));
}

export function listShows(
  db: Db,
  cb: (list: ShowSummary[]) => void,
): () => void {
  return db.on<Record<string, Stored>>(paths.shows(), (value) => {
    const list = Object.entries(value ?? {}).map(([id, s]) => ({
      id,
      title: s.title,
      updatedAt: s.updatedAt,
    }));
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    cb(list);
  });
}

export async function loadControl(
  db: Db,
  showId: string,
): Promise<Control | null> {
  const json = await db.get<string>(paths.control(showId));
  return json ? upgradeControl(JSON.parse(json) as Control) : null;
}

/** A song ruled when only one contestant could have it. */
interface OneSeatResult {
  seat: number;
  title: boolean;
  artist: boolean;
}

function upgradeProgress(p: GameProgress): GameProgress {
  if (p.type !== "song") return p;
  const results = p.results as (SongResult | OneSeatResult | null)[];
  return {
    ...p,
    results: results.map((r) => {
      if (!r || !("seat" in r)) return r;
      const of = (got: boolean): [boolean, boolean] => [
        got && r.seat === 0,
        got && r.seat === 1,
      ];
      return { title: of(r.title), artist: of(r.title && r.artist) };
    }),
  };
}

/** Controls saved with wildcards by name, or with five, or with no code. */
function upgradeControl(control: Control): Control {
  const spent = (w: number | string[] | undefined): number =>
    Math.min(
      WILDCARDS,
      Array.isArray(w) ? w.filter((id) => id === "public").length : (w ?? 0),
    );
  const [a, b] = control.wildcards ?? [];
  return {
    ...control,
    code: control.code ?? "",
    progress: Object.fromEntries(
      Object.entries(control.progress ?? {}).map(([id, p]) => [
        id,
        upgradeProgress(p),
      ]),
    ),
    wildcards: [spent(a), spent(b)],
  };
}

/** No vowels, so no words, and nothing that looks like something else. */
const CODE_LETTERS = "BCDFGHJKMNPQRSTVWXYZ";

/** A code no run has had, taken for this one. */
export async function newCode(db: Db, showId: string): Promise<string> {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const code = Array.from(
      bytes,
      (b) => CODE_LETTERS[b % CODE_LETTERS.length],
    ).join("");
    if (await db.get(paths.code(code))) continue;
    await db.set(paths.code(code), { showId, at: Date.now() });
    return code;
  }
}

/** As typed: any case, with spaces or without. */
export function cleanCode(text: string): string {
  return text.toUpperCase().replace(/[^A-Z]/g, "");
}

export function saveControl(db: Db, control: Control): Promise<void> {
  return db.set(paths.control(control.showId), JSON.stringify(control));
}

/**
 * The same game with another code, or with none: closed to the public. Either
 * way everybody who was in is out, and the question they had goes with them.
 */
export const withCode = (control: Control, code: string): Control => ({
  ...control,
  code,
  ask: null,
});

/**
 * Open a session, the only one alive: every other run loses its code, so its
 * phones are asked for the new one and its admins see it closed. All in one
 * write. What the public of those runs did stays in the database.
 */
export async function openRun(db: Db, showId: string): Promise<void> {
  const current: Current = { showId, openedAt: Date.now() };
  const writes: Record<string, unknown> = { [paths.current()]: current };
  const controls = await db.get<Record<string, string>>(paths.controls());
  for (const [id, json] of Object.entries(controls ?? {})) {
    if (id === showId) continue;
    const control = JSON.parse(json) as Control;
    if (!control.code) continue;
    const closed: Control = { ...control, code: "", ask: null };
    writes[paths.control(id)] = JSON.stringify(closed);
    writes[paths.stage(id)] = null;
  }
  await db.update("", writes);
}

/** Follow a session's control as saved, by this admin or by another. */
export function followControl(
  db: Db,
  showId: string,
  cb: (control: Control | null) => void,
): () => void {
  return db.on<string>(paths.control(showId), (json) =>
    cb(json ? upgradeControl(JSON.parse(json) as Control) : null),
  );
}

export function publishStage(db: Db, stage: Stage): Promise<void> {
  return db.set(paths.stage(stage.showId), JSON.stringify(stage));
}

/** Follow the open show, and its stage, wherever the admin moves them. */
export function followStage(
  db: Db,
  cb: (stage: Stage | null, current: Current | null) => void,
): () => void {
  let stopStage: (() => void) | null = null;
  // Not "" yet: that there is none open is news too.
  let showId: string | null = null;
  const stopCurrent = db.on<Current>(paths.current(), (current) => {
    const next = current?.showId ?? "";
    if (next === showId) return;
    showId = next;
    stopStage?.();
    stopStage = null;
    if (!next) {
      cb(null, null);
      return;
    }
    stopStage = db.on<string>(paths.stage(next), (json) => {
      cb(json ? (JSON.parse(json) as Stage) : null, current);
    });
  });
  return () => {
    stopCurrent();
    stopStage?.();
  };
}
