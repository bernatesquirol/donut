import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { useCountdown } from "../show/countdown";
import { createDb, paths } from "../show/db";
import { followStage } from "../show/store";
import type { Db } from "../show/db";
import type { Answer, Player, Stage, StageAsk } from "../show/types";
import { CatKeyboard } from "./CatKeyboard";

const PID_KEY = "donut.pid";

function myId(): string {
  let id = localStorage.getItem(PID_KEY);
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    id =
      "p" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(PID_KEY, id);
  }
  return id;
}

/**
 * Route `/join`: a phone in the audience.
 *
 * Pick a name, then wait. When a contestant uses the public wildcard (or the
 * donut's clock is stopped for the room), the question appears here; answer
 * before the admin closes it. Points go to the name, and the big screen keeps
 * the table.
 *
 * Who you are lives in this phone's localStorage (an id and the name), and
 * your points live in the database under that id, so a reload, a dead
 * battery or a lost connection gives you back the same name and score.
 */
export function JoinApp() {
  const config = useMemo(loadConfig, []);
  const db = useMemo(() => createDb(config), []);
  const pid = useMemo(myId, []);
  const [stage, setStage] = useState<Stage | null>(null);
  const [waiting, setWaiting] = useState(true);
  /** undefined while it loads: never show the name form before we know. */
  const [me, setMe] = useState<Player | null | undefined>(undefined);
  const connected = useConnection(db);
  const [name, setName] = useState(
    () => localStorage.getItem("donut.name") ?? "",
  );
  const [mine, setMine] = useState<Answer | null>(null);

  useEffect(
    () =>
      followStage(db, (s) => {
        setStage(s);
        setWaiting(false);
      }),
    [],
  );

  const showId = stage?.showId ?? "";
  useEffect(() => {
    setMe(undefined);
    if (!showId) return;
    return db.on<Player>(paths.player(showId, pid), setMe);
  }, [showId]);

  const askId = stage?.ask?.id ?? "";
  useEffect(() => {
    setMine(null);
    if (!showId || !askId) return;
    return db.on<Answer>(paths.answer(showId, askId, pid), setMine);
  }, [showId, askId]);

  async function join(as = name): Promise<void> {
    const clean = as.trim().slice(0, 24);
    if (!clean || !showId) return;
    if (as === name) localStorage.setItem("donut.name", clean);
    // An update, not a set: whatever points this id already has stay.
    await db.update(paths.player(showId, pid), {
      name: clean,
      joinedAt: Date.now(),
    });
  }

  // On the start page's trial, a phone stuck on the name form follows nothing
  // and looks broken. The name is only asked for where joining is the point.
  const scene = stage?.scene;
  useEffect(() => {
    if (config.live.trial && me === null && scene && scene !== "lobby")
      void join(name.trim() || "Públic");
  }, [me, scene]);

  const banner = !connected && (
    <div class="ph-offline">Sense connexió — reconnectant…</div>
  );

  if (waiting || (stage && me === undefined)) {
    return (
      <div class="ph ph-center">
        {banner}
        Connectant…
      </div>
    );
  }
  if (!stage) {
    return (
      <div class="ph ph-center">
        {banner}
        <div class="ph-logo">EL DONUT</div>
        <p>Encara no hi ha cap sessió oberta. Deixa aquesta pàgina oberta.</p>
      </div>
    );
  }

  if (!me) {
    return (
      <div class="ph ph-center">
        {banner}
        <div class="ph-logo">{stage.title || "EL DONUT"}</div>
        <p>Com et dius? El teu nom sortirà a la pantalla.</p>
        <input
          class="ph-name"
          type="text"
          maxLength={24}
          value={name}
          autoComplete="nickname"
          placeholder="El teu nom"
          onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && void join()}
        />
        <button
          class="ph-go"
          disabled={!name.trim()}
          onClick={() => void join()}
        >
          Entra
        </button>
      </div>
    );
  }

  const ask = stage.ask;
  return (
    <div class="ph">
      {banner}
      <header class="ph-top">
        <span>{me.name}</span>
        <b>{me.points ?? 0} punts</b>
      </header>
      {!ask && (
        <div class="ph-center grow">
          <div class="ph-logo small">{stage.title || "EL DONUT"}</div>
          <p class="ph-wait">
            {stage.scene === "game" && stage.game
              ? `Ara: ${stage.game.title}. `
              : ""}
            Quan un concursant demani el comodí del públic, la pregunta sortirà
            aquí.
          </p>
        </div>
      )}
      {ask && (
        <AskForm
          key={ask.id}
          db={db}
          stage={stage}
          mine={mine}
          onSend={(a) =>
            db.set(paths.answer(showId, ask.id, pid), {
              ...a,
              name: me.name,
              at: Date.now(),
            })
          }
        />
      )}
    </div>
  );
}

/** What this phone sent, as it is shown back. */
function answerText(ask: StageAsk, a: Answer): string {
  if (ask.kind === "quote") return ask.options[a.option] ?? "—";
  if (ask.kind === "song")
    return [a.text, a.artist].filter(Boolean).join(" — ");
  return a.text.toUpperCase();
}

function AskForm(props: {
  db: Db;
  stage: Stage;
  mine: Answer | null;
  onSend: (a: Pick<Answer, "text" | "artist" | "option">) => Promise<void>;
}) {
  const ask = props.stage.ask!;
  const left = useCountdown(props.db, ask.phase === "open" ? ask.endsAt : 0);
  const open = ask.phase === "open" && left !== 0;
  const [text, setText] = useState(props.mine?.text ?? "");
  const [artist, setArtist] = useState(props.mine?.artist ?? "");
  const [editing, setEditing] = useState(!props.mine);
  /** Sent, but the server has not confirmed it yet (no connection). */
  const [pending, setPending] = useState(false);
  // Out of time halfway through changing it: the one already sent stands.
  const sent = !!props.mine && (!editing || !open);

  function send(a: Pick<Answer, "text" | "artist" | "option">): void {
    // The SDK keeps the write and sends it as soon as it is back online, and
    // shows it locally at once: don't keep the keyboard up meanwhile.
    setEditing(false);
    setPending(true);
    props.onSend(a).then(
      () => setPending(false),
      () => {
        setPending(false);
        setEditing(true);
      },
    );
  }

  const result = ask.result;
  const mine = props.mine;
  // In capitals like what was typed, to compare them letter by letter.
  const shown =
    ask.kind === "spell" || ask.kind === "word"
      ? result?.answer.toUpperCase()
      : result?.answer;
  // The result gets here a moment before this answer's verdict does.
  const checking = !!mine && mine.correct === undefined;

  return (
    <div class="ph-ask">
      <div class="ph-askhead">
        <div class="ph-kicker">👥 PREGUNTA AL PÚBLIC</div>
        {open && left !== null && (
          <div class={`ph-clock ${left <= 5 ? "last" : ""}`}>{left}</div>
        )}
      </div>
      <div class="ph-heading">{ask.heading}</div>
      {ask.kind !== "song" && (
        <div class="ph-prompt">
          {ask.kind === "quote" ? `“${ask.prompt}”` : ask.prompt}
        </div>
      )}

      {ask.phase === "revealed" && (
        <div
          class={`ph-result ${!mine || checking ? "" : mine.correct ? "ok" : "ko"}`}
        >
          {!mine
            ? "No has respost"
            : checking
              ? "Comprovant…"
              : mine.correct
                ? `✓ Encertada! +${mine.points ?? 0}`
                : "✗ No era aquesta"}
          {mine && (
            <>
              <div class="ph-label">La teva resposta</div>
              <div class="ph-answer yours">{answerText(ask, mine)}</div>
            </>
          )}
          <div class="ph-label">Resposta correcta</div>
          <div class="ph-answer">
            {shown}
            {result?.detail ? ` — ${result.detail}` : ""}
          </div>
        </div>
      )}

      {ask.phase !== "revealed" && sent && (
        <div class="ph-sent">
          <div>
            {pending ? "Enviant… (esperant connexió)" : "Resposta enviada ✓"}
          </div>
          <div class="ph-answer">{answerText(ask, mine!)}</div>
          {open ? (
            <button class="ph-link" onClick={() => setEditing(true)}>
              Canvia-la
            </button>
          ) : (
            <div class="ph-wait">Temps! Esperant el resultat…</div>
          )}
        </div>
      )}

      {ask.phase !== "revealed" && !sent && !open && (
        <div class="ph-wait">Temps! Ja no es poden enviar respostes.</div>
      )}

      {open && !sent && ask.kind === "quote" && (
        <div class="ph-options">
          {ask.options.map((o, i) => (
            <button
              key={i}
              class="ph-option"
              onClick={() => send({ text: "", artist: "", option: i })}
            >
              <b>{i === 0 ? "A" : "B"}</b> {o}
            </button>
          ))}
        </div>
      )}

      {open && !sent && ask.kind === "song" && (
        <div class="ph-song">
          <label>
            Cançó
            <input
              type="text"
              value={text}
              autoComplete="off"
              autoCorrect="off"
              spellcheck={false}
              onInput={(e) => setText(e.currentTarget.value)}
            />
          </label>
          <label>
            Artista
            <input
              type="text"
              value={artist}
              autoComplete="off"
              autoCorrect="off"
              spellcheck={false}
              onInput={(e) => setArtist(e.currentTarget.value)}
            />
          </label>
          <button
            class="ph-go"
            disabled={!text.trim()}
            onClick={() =>
              send({
                text: text.trim(),
                artist: artist.trim(),
                option: -1,
              })
            }
          >
            Envia
          </button>
        </div>
      )}

      {open && !sent && (ask.kind === "spell" || ask.kind === "word") && (
        <CatKeyboard
          value={text}
          onChange={setText}
          submitLabel="Envia"
          onSubmit={() => send({ text: text.trim(), artist: "", option: -1 })}
        />
      )}
    </div>
  );
}

/**
 * Whether we are talking to the server, and pushing it to reconnect at once
 * when the phone comes back: the screen turns on again, the tab returns, the
 * network returns, or we have been cut off for a few seconds.
 */
function useConnection(db: Db): boolean {
  const [connected, setConnected] = useState(true);
  const live = useRef(true);

  useEffect(() => {
    let lostAt = 0;
    const stop = db.onConnected((c) => {
      live.current = c;
      lostAt = c ? 0 : Date.now();
      // A short blip is not worth a banner.
      if (c) setConnected(true);
    });
    const kick = () => {
      if (!live.current) db.reconnect();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") kick();
    };
    const tick = setInterval(() => {
      if (live.current) return;
      const lost = Date.now() - lostAt;
      if (lost > 1500) setConnected(false);
      // Leave a slow handshake alone; after that, don't wait for back-off.
      if (lost > 4000 && navigator.onLine !== false) kick();
    }, 3000);
    window.addEventListener("online", kick);
    window.addEventListener("pageshow", kick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      clearInterval(tick);
      window.removeEventListener("online", kick);
      window.removeEventListener("pageshow", kick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [db]);

  return connected;
}
