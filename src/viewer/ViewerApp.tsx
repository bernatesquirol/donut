import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig, type AppConfig } from "../config";
import { RemoteStore } from "../doc/remote";
import * as storage from "../doc/storage";
import { boardProgress, timeLimitOf, type GameDoc } from "../doc/types";
import { createGame, type GameHandle } from "../game/game";
import { redactionForAudience } from "../game/view";
import { readVersionFromUrl } from "../persistence";
import { link } from "../router";

/**
 * Route `/view`: one published document, resolved from the URL.
 *
 *   /view?id=<docId>        the catalogued latest version
 *   /view?id=<docId>&v=<hash>   that exact immutable version
 *
 * This is the shareable surface, and it is a different job from `/`: it has to
 * work for someone who has never opened the creator, on a machine with an
 * empty localStorage, from a link. Hence the chrome — a title, a status, an
 * error you can act on — around the same scene the game runs.
 */
export function ViewerApp() {
  const config = useMemo(() => loadConfig(), []);
  const id = new URLSearchParams(window.location.search).get("id");
  const version = readVersionFromUrl();

  // A pinned ?v= always goes to the store: localStorage only ever holds the
  // working copy, which is by definition not a published version.
  const [doc, setDoc] = useState<GameDoc | null>(() =>
    version ? null : id ? storage.load(id) : null,
  );
  const [status, setStatus] = useState(doc ? "" : "loading");

  useEffect(() => {
    if (doc) return;
    if (!id) {
      setStatus("no-id");
      return;
    }
    let cancelled = false;
    const remote = new RemoteStore(config);
    remote
      .fetch(id, version ?? undefined)
      .then((fetched) => {
        if (cancelled) return;
        if (fetched) setDoc(fetched);
        else setStatus("missing");
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("[viewer] remote fetch failed", err);
        setStatus(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
    // Resolving once on mount is intended; the id comes from the URL.
  }, []);

  if (!doc) {
    return (
      <div class="screen">
        <Header title="VISTA PUBLICADA" />
        <div class="card">
          {status === "loading" ? (
            <p class="muted">Carregant…</p>
          ) : status === "no-id" ? (
            <p class="muted">
              Aquesta pàgina mostra un document publicat. Obre'n un al{" "}
              <a href={link("/creator")}>creador de donuts</a>, publica'l i
              torna aquí amb <code>?id=…</code>
            </p>
          ) : status === "missing" ? (
            <p class="muted">
              No hi ha res publicat amb l'identificador <code>{id}</code>
              {version ? (
                <>
                  {" "}
                  en la versió <code>{version}</code>
                </>
              ) : null}
              .
            </p>
          ) : (
            <p class="error">{status}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div class="screen">
      <Header title={doc.title || "Sense títol"} />
      <Stage doc={doc} config={config} />
      <p class="muted">
        {doc.boards
          .map((b) => {
            const p = boardProgress(b);
            return `${b.player || "?"} ${p.done}/${p.total}`;
          })
          .join(" · ")}{" "}
        · {timeLimitOf(doc, config.game.timeLimit)} s per concursant · publicat
        el {new Date(doc.updatedAt).toLocaleString("ca-ES")}
        {version ? (
          <>
            {" "}
            · versió <code>{version}</code>
          </>
        ) : null}
      </p>
      <p class="muted">
        Aquesta pàgina només mostra els donuts: el presentador els porta des de
        la pantalla del <a href={link("/donut")}>joc</a>.
      </p>
    </div>
  );
}

function Header({ title }: { title: string }) {
  return (
    <header class="topbar">
      <h1>{title}</h1>
      <nav>
        <a href={link("/donut")}>Joc</a>
        <a href={link("/creator")}>Creador</a>
      </nav>
    </header>
  );
}

/**
 * The scene, read-only. Same host contract as the creator's preview, with one
 * difference that matters: the redaction.
 *
 * This page is a link, and anyone who has the link can open it — so it gets
 * the audience's view, not the host's. One question, the one being read out,
 * with the side of the stage the contestant who has to answer it is sitting
 * on; no expected answer, and no reading ahead on either donut.
 */
function Stage({ doc, config }: { doc: GameDoc; config: AppConfig }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    let handle: GameHandle | null = null;

    createGame(el, {
      config,
      doc,
      redaction: redactionForAudience(config),
    }).then((h) => {
      if (cancelled) {
        h.destroy();
        return;
      }
      handle = h;
    });

    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, [doc]);

  return <div class="preview tall" ref={host} />;
}
