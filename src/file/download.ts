import { link } from "../router";
import { paths, type Db } from "../show/db";
import { alone } from "../show/offline";
import { stageOf } from "../show/stage";
import { newControl, shortId, type Control, type Show } from "../show/types";
import { SESSION_SLOT, type FileSession } from "./file";

/** The session as it is now, points included, as another one. */
async function pack(db: Db, from: Show): Promise<FileSession> {
  const id = shortId("show");
  const show: Show = { ...from, id };
  const json = await db.get<string>(paths.control(from.id));
  const control: Control = {
    ...alone(json ? (JSON.parse(json) as Control) : newControl(show)),
    showId: id,
  };
  // Without the photos' originals: browsers give all the files, together,
  // little room, and the photos can be adjusted without them.
  const photos = await db.get(paths.photos(from.id));
  return {
    id,
    tree: {
      "donut-shows": {
        [id]: {
          title: show.title,
          updatedAt: show.updatedAt,
          json: JSON.stringify(show),
        },
      },
      "donut-live": {
        control: { [id]: JSON.stringify(control) },
        stage: { [id]: JSON.stringify(stageOf(show, control, Date.now())) },
        current: { showId: id, openedAt: Date.now() },
        ...(photos ? { photos: { [id]: photos } } : {}),
      },
    },
  };
}

/** Download the show, with everything it needs to run with no internet. */
export async function downloadFile(db: Db, show: Show): Promise<void> {
  const [session, page] = await Promise.all([
    pack(db, show),
    fetch(link("/offline.html"), { cache: "no-cache" }).then((res) => {
      if (!res.ok) throw new Error(`offline.html: ${res.status}`);
      return res.text();
    }),
  ]);
  const [before, after] = page.split(SESSION_SLOT);
  // A server that does not have it may answer with the site's own page.
  if (after === undefined) throw new Error("offline.html is another page");
  const inside = JSON.stringify(session).replace(/</g, "\\u003c");
  const slot = SESSION_SLOT.replace("null", () => inside);
  const url = URL.createObjectURL(
    new Blob([before, slot, after], { type: "text/html" }),
  );
  const a = document.createElement("a");
  a.href = url;
  const title = show.title.replace(/[^\p{L}\p{N}]+/gu, "-") || "donut";
  a.download = `${title}-${new Date().toISOString().slice(0, 10)}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
