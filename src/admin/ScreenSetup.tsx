import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Match } from "../game/match";
import { viewOf } from "../game/view";
import { liveOf } from "../live/project";
import { link } from "../router";
import {
  PREVIEW_ORIGIN,
  PREVIEW_READY,
  type PreviewScene,
} from "../screen/preview";
import type { Db } from "../show/db";
import { usePhotos } from "../show/photos";
import { stageOf } from "../show/stage";
import { followControl, publishStage } from "../show/store";
import {
  DONUT_SECONDS,
  GAME_LABEL,
  isGame,
  newControl,
  NO_MARGINS,
  type Control,
  type DonutGame,
  type GameItem,
  type Player,
  type SceneKind,
  type ScreenFit,
  type Show,
  type Stage,
} from "../show/types";
import { donutConfig, donutRedaction } from "./round";

const SHAPES: { label: string; w: number; h: number }[] = [
  { label: "16:9 · tele, projector", w: 1920, h: 1080 },
  { label: "16:10 · projector, portàtil", w: 1920, h: 1200 },
  { label: "4:3 · projector antic", w: 1024, h: 768 },
  { label: "21:9 · panoràmica", w: 2560, h: 1080 },
  { label: "32:9 · paret de leds", w: 3840, h: 1080 },
  { label: "9:16 · vertical", w: 1080, h: 1920 },
];

type Side = "top" | "right" | "bottom" | "left";
const SIDES: [Side, string][] = [
  ["top", "Dalt"],
  ["bottom", "Baix"],
  ["left", "Esquerra"],
  ["right", "Dreta"],
];
/** Per cent, on each side: with both at the most, a tenth of the screen is left. */
const MAX_MARGIN = 45;

/**
 * The admin's third mode: fitting the big screen to the one in the room.
 *
 * What is changed goes at once to the real screen, if this session is on it,
 * and is saved with the session. The previews are the real `/screen`, at the
 * size of each kind of projector, drawing scenes made up from this session.
 */
export function ScreenSetup(props: {
  db: Db;
  show: Show;
  onChange: (show: Show) => void;
  isOpen: boolean;
}) {
  const { db, show, isOpen } = props;
  const fit: ScreenFit = { ...NO_MARGINS, ...show.settings.screen };
  const photos = usePhotos(db, show.id);
  const [guide, setGuide] = useState(true);
  const [shape, setShape] = useState(0);
  const [own, setOwn] = useState({ w: 1280, h: 800 });
  const scenes = useMemo(() => scenesOf(show), [show]);
  const [picked, setPicked] = useState("");
  const scene = scenes.find((s) => s.id === picked) ?? scenes[0];
  const { swapSides } = show.settings;

  const preview = useMemo<PreviewScene>(
    () => ({
      stage: { ...scene.stage, guide },
      photos,
      players: SAMPLE_PLAYERS,
      answers: 12,
      donut: scene.donut ? boardOf(show, scene.donut) : null,
    }),
    [scene, guide, photos],
  );

  useRealScreen(props, guide);

  function set(patch: Partial<ScreenFit>): void {
    props.onChange({
      ...show,
      settings: { ...show.settings, screen: { ...fit, ...patch } },
    });
  }

  const margins = SIDES.map(([side]) => fit[side]);
  const even = margins.every((m) => m === margins[0]);
  const size = shape < SHAPES.length ? SHAPES[shape] : own;

  return (
    <div class="setup">
      <aside class="setup-tools">
        <section class="card">
          <h2>Què s'hi veu</h2>
          <label class="check">
            <input
              type="checkbox"
              checked={!!show.settings.lightScreen}
              onChange={(e) =>
                props.onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    lightScreen: e.currentTarget.checked,
                  },
                })
              }
            />
            Pantalla senzilla
          </label>
          <p class="muted">
            L'entrada, i des de la primera prova els dos concursants amb la foto
            i els comodins, sense punts. Només canvia per al Donut i quan es
            juga el comodí del públic.
          </p>
          <h2>Marges</h2>
          <Slider
            label={even ? "Tots" : "Tots (ara són diferents)"}
            value={Math.max(...margins)}
            max={MAX_MARGIN}
            unit="%"
            onInput={(n) => set({ top: n, right: n, bottom: n, left: n })}
          />
          {SIDES.map(([side, label]) => (
            <Slider
              key={side}
              label={label}
              value={fit[side]}
              max={MAX_MARGIN}
              unit="%"
              onInput={(n) => set({ [side]: n })}
            />
          ))}
          <h2>Mida dels textos</h2>
          <Slider
            label="Mida"
            value={Math.round(fit.text * 100)}
            min={60}
            max={150}
            step={5}
            unit="%"
            onInput={(n) => set({ text: n / 100 })}
          />
          <label class="check">
            <input
              type="checkbox"
              checked={guide}
              onChange={(e) => setGuide(e.currentTarget.checked)}
            />
            Dibuixa on acaben els marges
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={!!swapSides}
              onChange={(e) =>
                props.onChange({
                  ...show,
                  settings: {
                    ...show.settings,
                    swapSides: e.currentTarget.checked,
                  },
                })
              }
            />
            Intercanvia els costats dels concursants
          </label>
          <button class="sm" onClick={() => set(NO_MARGINS)}>
            Torna a la mida normal
          </button>
          <p class="muted">
            {isOpen
              ? "La pantalla gran de debò canvia alhora. La línia de punts hi surt mentre siguis en aquest mode."
              : "Aquesta sessió no és a la pantalla gran: ara només canvia la mostra."}
          </p>
        </section>
      </aside>

      <main class="setup-main">
        <div class="row scenes">
          {scenes.map((s) => (
            <button
              key={s.id}
              class={`tab ${s === scene ? "selected" : ""}`}
              onClick={() => setPicked(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div class="setup-big">
          <Screen w={size.w} h={size.h} scene={preview} />
        </div>
        <p class="muted setup-size">
          {size.w} × {size.h}
        </p>
        <div class="setup-shapes">
          {[...SHAPES, { label: "Una altra mida", ...own }].map((s, i) => (
            <button
              key={i}
              class={`setup-shape ${i === shape ? "selected" : ""}`}
              onClick={() => setShape(i)}
            >
              <Screen w={s.w} h={s.h} scene={preview} />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
        {shape === SHAPES.length && (
          <div class="row">
            {(["w", "h"] as const).map((side) => (
              <label class="field inline" key={side}>
                <span>
                  {side === "w" ? "Amplada" : "Alçada"} de la pantalla (px)
                </span>
                <input
                  type="number"
                  class="num"
                  min={320}
                  max={7680}
                  value={own[side]}
                  onChange={(e) => {
                    const n = Math.round(Number(e.currentTarget.value));
                    const px = Math.min(7680, Math.max(320, n || 320));
                    e.currentTarget.value = String(px);
                    setOwn({ ...own, [side]: px });
                  }}
                />
              </label>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min?: number;
  max: number;
  step?: number;
  unit: string;
  onInput: (value: number) => void;
}) {
  return (
    <label class="slider">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min ?? 0}
        max={props.max}
        step={props.step ?? 0.5}
        value={props.value}
        onInput={(e) => props.onInput(Number(e.currentTarget.value))}
      />
      <b>
        {props.value}
        {props.unit}
      </b>
    </label>
  );
}

/** The big screen at its real size in pixels, shrunk into its box. */
function Screen(props: { w: number; h: number; scene: PreviewScene }) {
  const { w, h, scene } = props;
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0);
  const latest = useRef(scene);
  latest.current = scene;
  const send = () =>
    frame.current?.contentWindow?.postMessage(latest.current, PREVIEW_ORIGIN);

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.data === PREVIEW_READY && e.source === frame.current?.contentWindow)
        send();
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);
  useEffect(send, [scene]);

  useEffect(() => {
    const el = box.current!;
    const measure = () =>
      setScale(Math.min(el.clientWidth / w, el.clientHeight / h));
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    return () => size.disconnect();
  }, [w, h]);

  return (
    <div class="setup-box" ref={box}>
      <div
        class="setup-frame"
        style={{ width: `${w * scale}px`, height: `${h * scale}px` }}
      >
        <iframe
          ref={frame}
          title="Mostra de la pantalla gran"
          tabIndex={-1}
          src={link("/screen?preview=on")}
          style={{
            width: `${w}px`,
            height: `${h}px`,
            transform: `scale(${scale})`,
          }}
        />
      </div>
    </div>
  );
}

/**
 * Directe is what publishes the stage, and it is not there in this mode: so
 * what is adjusted is put on the real screen from here, over what it had on.
 */
function useRealScreen(
  props: { db: Db; show: Show; isOpen: boolean },
  guide: boolean,
): void {
  const { db, show, isOpen } = props;
  const control = useRef<Control | null>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef(show);
  latest.current = show;

  const publish = (on: boolean) => {
    if (!control.current) return;
    const stage: Stage = stageOf(latest.current, control.current, Date.now());
    void publishStage(db, { ...stage, guide: on });
  };

  useEffect(() => {
    if (!isOpen) return;
    // Followed, not read once: the session can be closed from here too.
    const stop = followControl(db, show.id, (c) => {
      control.current = c;
      setReady(!!c);
    });
    return () => {
      stop();
      publish(false);
      control.current = null;
      setReady(false);
    };
  }, [show.id, isOpen]);

  const { screen, swapSides, lightScreen } = show.settings;
  useEffect(() => {
    if (!ready) return;
    // A slider moves many times a second.
    const timer = setTimeout(() => publish(guide), 60);
    return () => clearTimeout(timer);
  }, [ready, guide, swapSides, lightScreen, JSON.stringify(screen)]);
}

// --- what the previews show ----------------------------------------------------

interface Sample {
  id: string;
  label: string;
  stage: Stage;
  donut?: DonutGame;
}

const SAMPLE_PLAYERS: Record<string, Player> = Object.fromEntries(
  [
    "Ona",
    "Pol",
    "Maria Antònia",
    "Biel",
    "Els de la taula del fons",
    "Júlia",
    "Arnau",
    "Txell",
    "Quim",
  ].map((name, i) => [`p${i}`, { name, joinedAt: i, points: 9 - i }]),
);

/** The longest question of a prova: if that one fits, the rest do. */
function longest(game: GameItem): number {
  if (game.type === "donut") return 0;
  const length = (item: object) => JSON.stringify(item).length;
  return game.items.reduce(
    (best, item, i) => (length(item) > length(game.items[best]) ? i : best),
    0,
  );
}

function scenesOf(show: Show): Sample[] {
  const out: Sample[] = [];
  const blank = newControl(show, "BCDF");
  const add = (
    id: string,
    label: string,
    patch: Partial<Control>,
    donut?: DonutGame,
  ) =>
    out.push({
      id,
      label,
      stage: stageOf(show, { ...blank, ...patch }, 1),
      donut,
    });
  const simple = (scene: SceneKind, label: string, more = {}) =>
    add(scene, label, { scene, ...more });

  simple("lobby", "Entrada · QR");
  simple("logo", "Logo");
  show.order.forEach((item, step) => {
    if (item.type === "break") {
      if (!out.some((s) => s.id === "break"))
        add("break", "Publicitat", { scene: "break", step });
      return;
    }
    if (!isGame(item)) return;
    const title = item.title || GAME_LABEL[item.type];
    const on = { scene: "game" as const, step };
    if (item.type === "donut") return add(item.id, title, on, item);
    if (!item.items.length) return;
    const index = longest(item);
    const at = (revealed: boolean) => ({
      ...on,
      progress: {
        [item.id]:
          item.type === "spelling"
            ? {
                type: "spelling" as const,
                index,
                marks: item.items.map(() => "open" as const),
                revealed,
              }
            : item.type === "quote"
              ? {
                  type: "quote" as const,
                  index,
                  chosen: item.items.map(() => -1),
                  revealed,
                }
              : {
                  type: "song" as const,
                  index,
                  results: item.items.map(() => null),
                  revealed,
                },
      },
    });
    add(item.id, title, at(false));
    add(`${item.id}-r`, `${title} · resposta`, at(true));
  });

  const step = show.order.findIndex((i) => isGame(i));
  add("ask", "Comodí del públic", {
    scene: step < 0 ? "scores" : "game",
    step: Math.max(0, step),
    ask: {
      id: "sample",
      kind: "word",
      seat: 0,
      heading: "LLETRA D",
      prompt:
        "Rosca de pasta fregida, sovint amb sucre per sobre, que es menja per esmorzar o per berenar.",
      options: [],
      expected: { text: "donut", artist: "", option: -1 },
      phase: "votes",
      votes: {
        total: 12,
        tally: [],
        top: [
          { text: "donut", count: 7 },
          { text: "dònut", count: 3 },
          { text: "drap", count: 2 },
        ],
      },
      overrides: {},
      scored: false,
      result: null,
    },
  });
  simple("scores", "Recompte final");
  const first = show.order.find(isGame);
  simple("winner", "Guanyador", {
    winnerRevealed: true,
    adjust: first ? { [first.id]: [1, 0] } : {},
  });
  simple("publicWinner", "Guanyador del públic", {
    publicWinnerRevealed: true,
  });
  return out;
}

/** The board as it is before anybody plays, with a few letters ruled. */
function boardOf(show: Show, game: DonutGame) {
  const config = donutConfig(show);
  const doc = {
    ...game.doc,
    timeLimit: show.settings.donutSeconds || DONUT_SECONDS,
  };
  const match = new Match(doc, {
    timeLimit: doc.timeLimit,
    strikeLimit: 1000,
    warnAt: 0,
  });
  match.markCorrect();
  match.markCorrect();
  match.markWrong();
  const view = viewOf(
    { ...match.snapshot, running: true },
    doc,
    config,
    donutRedaction(config),
  );
  return liveOf(
    view,
    {
      running: false,
      remainingAtStart: match.seat.remainingMs,
      startedAt: null,
    },
    1,
    game.title,
  );
}
