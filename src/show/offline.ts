import { useEffect, useState } from "preact/hooks";
import type { AppConfig } from "../config";
import { firebaseConfigured } from "../persistence/firebase";
import { copyClips } from "./audio";
import { localDb, onlineDb, paths, type Current, type Db } from "./db";
import { stageOf } from "./stage";
import { isOffline, setOffline, watchOffline } from "./offlineFlag";
import { shortId, type Control, type Show } from "./types";

/**
 * Offline mode: the show on one computer, in the tabs of one browser.
 *
 * While there is a connection the admin keeps a copy of the open session in
 * this browser (`mirror`), points and round included. So switching needs
 * neither the network nor a reload, which without one would leave no page:
 * every tab moves to the copy where it stands. Phones cannot follow, being
 * other machines.
 *
 * Going back takes what was done to Firebase first (`syncBack`), and only
 * then moves the tabs. Until that has worked the show stays offline, so there
 * is never work here that nobody knows about.
 */

/** What the session was in Firebase when it was last copied here. */
interface Base {
  updatedAt: string;
  /** `played` of its control. */
  control: string;
}
const basePath = (id: string) => `offline/base/${id}`;

interface Stored {
  title: string;
  updatedAt: string;
  json: string;
}

/** Whether there is anything to be offline from. */
export function canGoOffline(config: AppConfig): boolean {
  return !config.live.trial && firebaseConfigured(config.live.firebase);
}

/** Follows the switch, from whichever tab it is pressed in. */
export function useOffline(config: AppConfig): boolean {
  const [on, setOn] = useState(isOffline);
  useEffect(() => watchOffline(() => setOn(isOffline())), []);
  return on && canGoOffline(config);
}

/** A control without the public's part, which only lives online. */
export const alone = (c: Control): Control => ({ ...c, code: "", ask: null });
const played = (json: string | null): string =>
  json ? JSON.stringify(alone(JSON.parse(json) as Control)) : "";

/** A full browser costs the safety net, not the show. */
async function attempt(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (err) {
    console.warn("[offline] could not keep a copy", err);
  }
}

/**
 * Keep this session copied in this browser for as long as it is open in the
 * admin with a connection. Returns the unsubscribe.
 */
export function mirror(from: Db, to: Db, id: string): () => void {
  let updatedAt = "";
  let control = "";
  const base = () =>
    to.set(basePath(id), { updatedAt, control } satisfies Base);
  const stops = [
    from.on<Stored>(paths.show(id), (stored) => {
      if (!stored) return;
      updatedAt = stored.updatedAt;
      void attempt(() => to.set(paths.show(id), stored).then(base));
    }),
    from.on<string>(paths.control(id), (json) => {
      control = played(json);
      void attempt(() => to.set(paths.control(id), control || null).then(base));
    }),
    from.on(paths.photos(id), (photos) => {
      void attempt(() => to.set(paths.photos(id), photos));
    }),
    from.on(paths.originals(id), (originals) => {
      void attempt(() => to.set(paths.originals(id), originals));
    }),
  ];
  return () => stops.forEach((stop) => stop());
}

/** Put a session on this browser's big screen, with nobody else watching. */
export async function putOnScreen(db: Db, show: Show): Promise<void> {
  const json = await db.get<string>(paths.control(show.id));
  if (json) {
    const stage = stageOf(show, JSON.parse(json) as Control, Date.now());
    await db.set(paths.stage(show.id), JSON.stringify(stage));
  }
  const current: Current = { showId: show.id, openedAt: Date.now() };
  await db.set(paths.current(), current);
}

/** Every tab to the copy. With no session open, to the one that was last. */
export async function goOffline(show: Show | null): Promise<void> {
  if (show) await putOnScreen(localDb(), show);
  setOffline(true);
}

/** Long enough for a slow connection, short enough to be waited for. */
const PATIENCE = 8000;

function within<T>(work: Promise<T>): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((_, fail) =>
      setTimeout(() => fail(new Error("no connection")), PATIENCE),
    ),
  ]);
}

function connected(db: Db): Promise<void> {
  return new Promise((done) => {
    let stop = () => {};
    stop = db.onConnected((on) => {
      if (!on) return;
      done();
      queueMicrotask(() => stop());
    });
  });
}

/** The same session, whatever its time stamp says. */
const content = (stored: Stored): string =>
  JSON.stringify({ ...(JSON.parse(stored.json) as Show), updatedAt: "" });

/**
 * Take to `online` whatever was done here. A session changed in both places
 * is kept as another one, so that neither is lost. All in one write.
 * Returns the names of those copies.
 */
export async function syncBack(here: Db, online: Db): Promise<string[]> {
  const shows = (await here.get<Record<string, Stored>>(paths.shows())) ?? {};
  const writes: Record<string, unknown> = {};
  const copies: string[] = [];

  for (const [id, mine] of Object.entries(shows)) {
    const base = await here.get<Base>(basePath(id));
    const json = await here.get<string>(paths.control(id));
    const photos = await here.get(paths.photos(id));
    const originals = await here.get(paths.originals(id));
    const edited = mine.updatedAt !== base?.updatedAt;
    const ruled = played(json) !== (base?.control ?? "");
    if (!edited && !ruled) continue;

    const theirs = await online.get<Stored>(paths.show(id));
    const theirControl = await online.get<string>(paths.control(id));
    const clash =
      (edited &&
        !!theirs &&
        theirs.updatedAt !== base?.updatedAt &&
        content(theirs) !== content(mine)) ||
      (ruled && !!base && played(theirControl) !== base.control);

    let show = JSON.parse(mine.json) as Show;
    let to = id;
    if (clash) {
      to = shortId("show");
      const title = `${mine.title} (fora de línia)`;
      show = { ...show, id: to, title };
      copies.push(title);
      await copyClips(id, to).catch((err) =>
        console.warn("[offline] sounds not copied", err),
      );
    }
    if (clash || edited || !theirs) {
      const stored: Stored = {
        title: show.title,
        updatedAt: mine.updatedAt,
        json: JSON.stringify(show),
      };
      writes[paths.show(to)] = stored;
    }
    writes[paths.photos(to)] = photos;
    writes[paths.originals(to)] = originals;
    if (json && (clash || ruled)) {
      // Its code is still the one the phones have.
      const code =
        clash || !theirControl
          ? ""
          : (JSON.parse(theirControl) as Control).code;
      const control: Control = {
        ...alone(JSON.parse(json) as Control),
        showId: to,
        code: code ?? "",
      };
      writes[paths.control(to)] = JSON.stringify(control);
      writes[paths.stage(to)] = JSON.stringify(
        stageOf(show, control, Date.now()),
      );
    }
  }
  if (Object.keys(writes).length) await online.update("", writes);
  return copies;
}

/**
 * Back to Firebase, with everything done here. Throws, and stays offline, if
 * there is no connection.
 */
export async function goOnline(config: AppConfig): Promise<string[]> {
  const online = onlineDb(config);
  const copies = await within(
    connected(online).then(() => syncBack(localDb(), online)),
  );
  setOffline(false);
  return copies;
}
