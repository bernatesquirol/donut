import { loadConfig, type AppConfig } from "../config";
import { RemoteStore } from "../doc/remote";
import * as storage from "../doc/storage";
import { starterDoc, type GameDoc } from "../doc/types";
import { readVersionFromUrl } from "../persistence";
import { addNotice, failNotice } from "../ui/notice";
import { startConsole } from "./console";

/**
 * Route `/donut`, and `/?id=`: the host's console, full-screen.
 *
 * Resolves the round, then hands the whole screen to `startConsole`, which
 * the admin screen also uses for the final.
 */
export async function mount(root: HTMLElement): Promise<void> {
  root.classList.add("fullscreen");

  const config = loadConfig();

  // Resolving may go to the network, so say so, and stay on this notice if it
  // comes back empty-handed.
  const notice = addNotice(root, "Carregant…");
  let doc: GameDoc;
  try {
    doc = await resolveDoc(config);
  } catch (err) {
    failNotice(
      notice,
      "No s'ha pogut carregar la ronda",
      err instanceof Error ? err.message : String(err),
    );
    return;
  }
  notice.remove();

  const host = document.createElement("div");
  host.className = "stage-host";
  root.appendChild(host);

  await startConsole(host, { config, doc });
}

/**
 * Which round to play.
 *
 *   /donut            the most recently saved local document, else the demo
 *   /?id=<docId>      that document — this browser's copy if it has one,
 *                     otherwise the published one from shared storage
 *   /?id=…&v=<hash>   that exact published version, ignoring any local copy
 *
 * The remote leg is what makes a published round playable from a link on a
 * machine that has never opened the creator. It also throws rather than
 * falling back: `?id=` used to quietly play whatever that browser happened to
 * have open, which is indistinguishable from the link working.
 */
async function resolveDoc(config: AppConfig): Promise<GameDoc> {
  const id = new URLSearchParams(window.location.search).get("id");
  if (!id) return storage.loadLatest() ?? starterDoc();

  const version = readVersionFromUrl();

  // A pinned version always comes from the store: localStorage only ever
  // holds the working copy, which is by definition not a published version.
  if (!version) {
    const local = storage.load(id);
    if (local) return local;
  }

  const remote = new RemoteStore(config);
  const fetched = await remote.fetch(id, version ?? undefined);
  if (fetched) return fetched;

  if (!remote.enabled) {
    throw new Error(
      `En aquest ordinador no hi ha res desat amb l'identificador «${id}», i ` +
        `no hi ha cap magatzem compartit configurat on buscar-ho.`,
    );
  }
  throw new Error(
    version
      ? `No hi ha cap versió «${version}» publicada de «${id}».`
      : `No hi ha res publicat amb l'identificador «${id}».`,
  );
}
