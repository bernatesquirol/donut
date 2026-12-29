import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadConfig } from "../config";
import { link } from "../router";
import { useCountdown } from "../show/countdown";
import { createDb, paths } from "../show/db";
import { cleanCode, followStage } from "../show/store";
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

const codeInLink = () =>
  cleanCode(new URLSearchParams(location.search).get("codi") ?? "");

/** Keep the code in the address, so that a reload carries on. */
function putCodeInLink(code: string): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set("codi", code);
  else url.searchParams.delete("codi");
  history.replaceState(null, "", url);
}

/**
 * Route `/join`: a phone in the audience.
 *
 * First the code on the big screen, which the QR brings along. Every run of a
 * session has its own, so when the admin starts again this phone is asked for
 * the new one, and comes in as somebody new.
 */
export function JoinApp() {
  const config = useMemo(loadConfig, []);
  const db = useMemo(() => createDb(config), []);
  const [stage, setStage] = useState<Stage | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [entered, setEntered] = useState(codeInLink);
  /** The run this phone was in, to say why it is asked again. */
  const [was, setWas] = useState("");
  const connected = useConnection(db);

  useEffect(
    () =>
      followStage(db, (s) => {
        setStage(s);
        setWaiting(false);
      }),
    [],
  );

  const now = stage?.code ?? "";
  // The trial is one browser's: nothing to tell apart.
  const code = config.live.trial ? now : entered;
  const inside = !!now && code === now;
  useEffect(() => {
    if (inside) setWas(now);
  }, [inside, now]);

  const banner = !connected && (
    <div class="ph-offline">Sense connexió — reconnectant…</div>
  );

  if (waiting) {
    return (
      <div class="ph ph-center">
        {banner}
        Connectant…
      </div>
    );
  }
  if (!stage || !now) {
    return (
      <div class="ph ph-center">
        {banner}
        <Logos />
        <p>Encara no hi ha cap sessió oberta. Deixa aquesta pàgina oberta.</p>
      </div>
    );
  }
  if (!inside) {
    return (
      <CodeForm
        banner={banner}
        title={stage.title}
        // A finished run's code, from this phone or from an old link.
        ended={!!code && (code === was || code === codeInLink())}
        onCode={(typed) => {
          if (typed !== now) return false;
          putCodeInLink(typed);
          setEntered(typed);
          return true;
        }}
      />
    );
  }
  return (
    <Room
      key={now}
      db={db}
      trial={config.live.trial}
      stage={stage}
      banner={banner}
    />
  );
}

/** The station and the show. `small`: over a form, to leave it room. */
function Logos(props: { small?: boolean }) {
  return (
    <div class={`ph-logos ${props.small ? "small" : ""}`}>
      <img src={link("/assets/radio-mandra.png")} alt="Ràdio Mandra" />
      <img src={link("/assets/el-donut.png")} alt="El Donut" />
    </div>
  );
}

function CodeForm(props: {
  banner: ComponentChildren;
  title: string;
  ended: boolean;
  /** False when it is not the one. */
  onCode: (code: string) => boolean;
}) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const code = cleanCode(text);
  const send = () => {
    if (code) setWrong(!props.onCode(code));
  };
  return (
    <div class="ph ph-center">
      {props.banner}
      <Logos small />
      <div class="ph-logo">{props.title || "EL DONUT"}</div>
      <p>
        {props.ended
          ? "La sessió ha tornat a començar. Escriu el codi nou que surt a la pantalla."
          : "Escriu el codi que surt a la pantalla."}
      </p>
      <input
        class="ph-name ph-code"
        type="text"
        maxLength={8}
        value={text}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellcheck={false}
        placeholder="Codi"
        aria-label="Codi"
        onInput={(e) => {
          setText(e.currentTarget.value);
          setWrong(false);
        }}
        onKeyDown={(e) => e.key === "Enter" && send()}
      />
      {wrong && (
        <p class="ph-wrong" role="alert">
          Aquest codi no és el d'ara. Mira'l bé a la pantalla.
        </p>
      )}
      <button class="ph-go" disabled={!code} onClick={send}>
        Continua
      </button>
    </div>
  );
}

/**
 * Inside a run: pick a name, then wait. When a contestant uses the public
 * wildcard (or the donut's clock is stopped for the room), the question
 * appears here; answer before the admin closes it. Points go to the name, and
 * the big screen keeps the table.
 *
 * Who you are is an id in this phone's localStorage, and your name and points
 * live in the database under the run's code and that id, so a reload, a dead
 * battery or a lost connection gives you back the same name and score.
 */
function Room(props: {
  db: Db;
  trial: boolean;
  stage: Stage;
  banner: ComponentChildren;
}) {
  const { db, trial, stage, banner } = props;
  const { code } = stage;
  const pid = useMemo(myId, []);
  /** undefined while it loads: never show the name form before we know. */
  const [me, setMe] = useState<Player | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [mine, setMine] = useState<Answer | null>(null);

  useEffect(() => db.on<Player>(paths.player(code, pid), setMe), []);

  const askId = stage.ask?.id ?? "";
  useEffect(() => {
    setMine(null);
    if (!askId) return;
    return db.on<Answer>(paths.answer(code, askId, pid), setMine);
  }, [askId]);

  async function join(as = name): Promise<void> {
    const clean = as.trim().slice(0, 24);
    if (!clean) return;
    // An update, not a set: whatever points this id already has stay.
    await db.update(paths.player(code, pid), {
      name: clean,
      joinedAt: Date.now(),
    });
  }

  // On the start page's trial, a phone stuck on the name form follows nothing
  // and looks broken. The name is only asked for where joining is the point.
  const { scene } = stage;
  useEffect(() => {
    if (trial && me === null && scene !== "lobby" && scene !== "logo")
      void join(name.trim() || "Públic");
  }, [me, scene]);

  if (me === undefined) {
    return (
      <div class="ph ph-center">
        {banner}
        Connectant…
      </div>
    );
  }

  if (!me) {
    return (
      <div class="ph ph-center">
        {banner}
        <Logos small />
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
          <Logos />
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
            db.set(paths.answer(code, ask.id, pid), {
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
      {ask.kind !== "song" && ask.prompt && (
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
