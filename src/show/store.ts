import { paths, type Current, type Db } from "./db";
import {
  shortId,
  type Control,
  type GameItem,
  type Show,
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

/** Shows saved while loose text was a list of lines, `unread`. */
export function upgrade(show: Show): Show {
  return {
    ...show,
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

/** Controls saved when there were three wildcards, listed by name. */
function upgradeControl(control: Control): Control {
  const spent = (w: number | string[] | undefined): number =>
    Array.isArray(w) ? w.filter((id) => id === "public").length : (w ?? 0);
  const [a, b] = control.wildcards ?? [];
  return { ...control, wildcards: [spent(a), spent(b)] };
}

export function saveControl(db: Db, control: Control): Promise<void> {
  return db.set(paths.control(control.showId), JSON.stringify(control));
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
  let showId = "";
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
