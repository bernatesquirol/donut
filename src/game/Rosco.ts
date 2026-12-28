import {
  Circle,
  Container,
  FederatedPointerEvent,
  Graphics,
  Text,
  TextStyle,
} from "pixi.js";
import { fonts, theme, type Palette } from "../theme";
import {
  donutShape,
  lastPart,
  OUTER_MIN,
  snippet,
  type DonutShape,
  type Point,
} from "./cut";
import type { Ruling } from "./match";
import type { LetterView, SeatView } from "./view";

/**
 * One contestant's donut: their alphabet in a ring, their clock in the hole.
 * Cut out of paper by hand, or so it looks, and nobody else's is the same.
 *
 * Everything a host has to read at a glance lives here — whose turn it is,
 * which letter is on the table, how each letter was ruled, and how much clock
 * is left. The ring of remaining time is drawn just inside the letters because
 * a bar somewhere else on screen is a second thing to look at, and there is no
 * time to look twice.
 *
 * Sized by `resize(diameter)`; it draws itself centred on its own origin and
 * knows nothing about the stage.
 *
 * Two inputs, and the split matters: `setSeat` is structure and arrives when
 * something happens, `setClock` is a number and arrives every frame. A live
 * round runs the clock off a shared anchor, so its reading changes constantly
 * while nothing else does.
 */
export class Rosco extends Container {
  private paper = new Graphics();
  private timeRing = new Graphics();
  private discs = new Container();
  private letters: LetterDisc[] = [];

  private nameText: Text;
  private clockText: Text;
  private scoreText: Text;

  /** What the shape is made from, and the shape. */
  private cutFor = "";
  private shape: DonutShape = donutShape("");

  private seat: SeatView | null = null;
  private remainingMs = 0;
  private isActive = false;
  private diameter = 0;
  /** Seconds of accumulated time, for the active letter's pulse. */
  private elapsed = 0;
  /** Last clock string pushed into the Text, to avoid re-rasterising it. */
  private shownClock = "";
  private warnAtMs = 15000;
  /** 1 with the letters in their discs, 0 with only the discs' colours. */
  private lettering = 1;

  /** A letter was clicked. The creator uses this to select one for editing. */
  onPick: (index: number) => void = () => {};

  constructor() {
    super();

    this.nameText = label(13, theme.textDim, fonts.slab);
    this.clockText = label(44, theme.textBright, fonts.slab);
    this.scoreText = label(13, theme.textDim, fonts.ui);

    this.addChild(this.paper, this.timeRing, this.discs);
    this.addChild(this.nameText, this.clockText, this.scoreText);
  }

  /**
   * Point at a contestant. Discs are reconciled by position rather than
   * rebuilt, so a re-render costs nothing when only a ruling changed.
   *
   * `cutFor` is what the shape is made from: the name, or something more when
   * both contestants have the same one.
   */
  setSeat(seat: SeatView, warnAtMs: number, cutFor = seat.player): void {
    const rebuild =
      seat.letters.length !== this.letters.length || cutFor !== this.cutFor;
    if (cutFor !== this.cutFor) {
      this.cutFor = cutFor;
      this.shape = donutShape(cutFor);
    }
    this.seat = seat;
    this.warnAtMs = warnAtMs;
    this.remainingMs = seat.remainingMs;

    if (rebuild) {
      for (const disc of this.letters) disc.destroy({ children: true });
      this.letters = seat.letters.map((letter, index) => {
        const disc = new LetterDisc(letter, `${cutFor} ${index}`, () =>
          this.onPick(index),
        );
        this.discs.addChild(disc);
        return disc;
      });
      this.layout();
    } else {
      seat.letters.forEach((letter, i) => this.letters[i].setLetter(letter));
    }

    this.render();
  }

  /** The clock reading for this frame. Cheap by design. */
  setClock(remainingMs: number): void {
    this.remainingMs = remainingMs;
  }

  /** Which letter the creator has open in its form, if any. */
  setSelected(index: number | null): void {
    this.letters.forEach((disc, i) => disc.setSelected(i === index));
  }

  setActive(active: boolean): void {
    if (active === this.isActive) return;
    this.isActive = active;
    this.render();
  }

  resize(diameter: number): void {
    if (diameter === this.diameter) return;
    this.diameter = diameter;
    this.layout();
    this.render();
  }

  /**
   * How much of the letters is showing. A donut too small to read them says
   * more as a ring of marks, so they fade out on the way down.
   */
  setLettering(amount: number): void {
    // Stepped, for the same reason as the pulse.
    const stepped = Math.round(amount * 8) / 8;
    if (stepped === this.lettering) return;
    this.lettering = stepped;
    for (const disc of this.letters) disc.setLettering(stepped);
    this.fitTexts();
  }

  /** One frame: the clock readout and the pulse under the active letter. */
  update(deltaMS: number): void {
    this.elapsed += deltaMS / 1000;
    const seat = this.seat;
    if (!seat) return;

    // A half-second sine, only on the active donut: a pulse on both would be
    // two things blinking and no signal.
    const pulse = this.isActive
      ? 0.5 + 0.5 * Math.sin(this.elapsed * Math.PI * 2)
      : 0;
    if (seat.index >= 0) this.letters[seat.index]?.setPulse(pulse);

    this.drawClock();
  }

  // --- drawing ----------------------------------------------------------

  private get radius(): number {
    return this.diameter / 2;
  }

  /** Radius of the circle the letter discs sit on. */
  private get ringRadius(): number {
    return this.radius * OUTER_MIN - this.discRadius * 1.05;
  }

  /**
   * Disc radius: whichever is smaller of "the ring is full" and a cap, so a
   * short alphabet gets big letters but not comically big ones.
   */
  private get discRadius(): number {
    const n = Math.max(1, this.letters.length);
    const packed = this.radius * Math.sin(Math.PI / n) * 0.88;
    return Math.max(4, Math.min(packed, this.radius * 0.15));
  }

  private layout(): void {
    if (this.diameter <= 0) return;

    const r = this.ringRadius;
    const size = this.discRadius;
    const n = Math.max(1, this.letters.length);

    this.letters.forEach((disc, i) => {
      // Clockwise from the top, so A is where a reader expects it.
      const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
      disc.place(Math.cos(angle) * r, Math.sin(angle) * r, size);
    });

    this.paper
      .clear()
      .poly(this.sized(this.shape.outer))
      .fill({ color: theme.donut })
      .poly(this.sized(this.shape.hole))
      .fill({ color: theme.bg });

    const d = this.diameter;
    this.fitTexts();

    const [x, y] = this.shape.centre.map((v) => v * this.radius);
    this.nameText.position.set(x, y - d * 0.135);
    this.clockText.position.set(x, y - d * 0.005);
    this.scoreText.position.set(x, y + d * 0.135);

    // The clock string is unchanged but its font size is not.
    this.shownClock = "";
  }

  private sized(points: Point[]): number[] {
    return points.flatMap(([x, y]) => [x * this.radius, y * this.radius]);
  }

  /** The texts in the hole, made smaller if they would reach its edge. */
  private fitTexts(): void {
    const d = this.diameter;
    if (d <= 0) return;
    // The hole is narrower where the name and the score are.
    shrink(this.nameText, Math.max(9, d * 0.06), d * 0.36);
    shrink(this.clockText, Math.max(8, d * 0.13), d * 0.42);
    shrink(this.scoreText, Math.max(8, d * 0.036), d * 0.34);
    // A count too small to read is only in the clock's way.
    this.scoreText.visible = this.lettering > 0.5;
  }

  /** Everything that only changes when the match does. */
  private render(): void {
    const seat = this.seat;
    if (!seat || this.diameter <= 0) return;

    this.nameText.text = seat.player.toUpperCase();
    this.nameText.style.fill = this.isActive ? theme.accent : theme.textDim;

    const total = seat.letters.filter((l) => l.inPlay).length;
    const left = total - seat.correct - seat.wrong;
    this.scoreText.text = `✓ ${seat.correct}  ✗ ${seat.wrong}\n${left === 1 ? "en queda" : "en queden"} ${left}`;
    this.fitTexts();

    this.letters.forEach((disc, i) => {
      disc.setRuling(seat.letters[i].ruling, i === seat.index, this.isActive);
      disc.setLettering(this.lettering);
      if (i !== seat.index) disc.setPulse(0);
    });

    // Redrawn here as well as per-frame so a paused donut is never blank.
    this.drawClock();
  }

  private drawClock(): void {
    const seat = this.seat;
    if (!seat || this.diameter <= 0) return;

    const ms = this.remainingMs;
    const text = clockLabel(ms);
    const urgent = ms <= this.warnAtMs && ms > 0;

    if (text !== this.shownClock) {
      this.shownClock = text;
      this.clockText.text = text;
    }
    this.clockText.style.fill = seat.done
      ? theme.textDim
      : urgent
        ? theme.danger
        : this.isActive
          ? theme.textBright
          : theme.textDim;

    const fraction = Math.max(0, Math.min(1, ms / Math.max(1, seat.limitMs)));
    const g = this.timeRing.clear();
    if (fraction <= 0) return;

    // Along the edge of the hole. It is used up from the first letter on, the
    // way the letters run, so the last seconds are over the last letters.
    g.poly(this.sized(lastPart(this.shape.hole, fraction)), false).stroke({
      width: Math.max(2, this.diameter * 0.016),
      color: urgent
        ? theme.danger
        : this.isActive
          ? theme.textBright
          : theme.textDim,
      join: "round",
    });
  }
}

/**
 * One letter of the alphabet, on the ring.
 *
 * How it was ruled is told by shape and by light against dark, never by
 * colour alone: a tired projector takes the colours first.
 */
class LetterDisc extends Container {
  private bg = new Graphics();
  /** Not `label`: pixi's Container already declares that as a string. */
  private caption: Text;

  private view: LetterView;
  private onTable = false;
  private hot = false;
  private selected = false;
  private pulse = 0;
  private size = 0;
  private lettering = 1;

  private outline: Point[];

  constructor(view: LetterView, cutFor: string, onPick: () => void) {
    super();
    this.view = view;
    this.outline = snippet(cutFor);
    this.caption = label(12, theme.ink, fonts.slab);
    this.caption.text = view.letter;
    this.addChild(this.bg, this.caption);

    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointertap", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      onPick();
    });
  }

  setLetter(view: LetterView): void {
    const same =
      view.letter === this.view.letter && view.inPlay === this.view.inPlay;
    this.view = view;
    if (same) return;
    this.caption.text = view.letter;
    this.redraw();
  }

  setSelected(selected: boolean): void {
    if (selected === this.selected) return;
    this.selected = selected;
    this.redraw();
  }

  setRuling(ruling: Ruling, onTable: boolean, hot: boolean): void {
    if (
      ruling === this.view.ruling &&
      onTable === this.onTable &&
      hot === this.hot
    ) {
      return;
    }
    this.view = { ...this.view, ruling };
    this.onTable = onTable;
    this.hot = hot;
    this.redraw();
  }

  setLettering(amount: number): void {
    if (amount === this.lettering) return;
    this.lettering = amount;
    this.redraw();
  }

  setPulse(pulse: number): void {
    // Only the disc on the table animates, and only while its donut is live.
    if (!this.onTable || !this.hot) {
      if (this.pulse === 0) return;
      this.pulse = 0;
      this.redraw();
      return;
    }
    // Quantised: a redraw per frame per letter is a lot of Graphics churn for
    // a glow nobody can see moving in 1/16th steps.
    const stepped = Math.round(pulse * 16) / 16;
    if (stepped === this.pulse) return;
    this.pulse = stepped;
    this.redraw();
  }

  place(x: number, y: number, size: number): void {
    this.position.set(x, y);
    this.size = size;
    this.hitArea = new Circle(0, 0, size);
    setSize(this.caption, Math.max(7, size * 0.98));
    this.redraw();
  }

  private redraw(): void {
    const s = this.size;
    if (s <= 0) return;

    const { inPlay, ruling } = this.view;
    const g = this.bg.clear();
    const blob = (radius: number) =>
      g.poly(this.outline.flatMap(([x, y]) => [x * radius, y * radius]));

    // The letter on the table is drawn bigger and ringed, so it reads before
    // the rulings do: the host is looking for "where am I", not "how did
    // that go". On the donut that waits, it is only ringed.
    const scale = this.onTable && this.hot ? 1.18 : 1;
    let text: keyof Palette = "ink";

    if (this.onTable) {
      blob(s * scale)
        .fill({ color: theme.paper })
        .stroke({ width: Math.max(2, s * 0.2), color: theme.ink });
    } else if (!inPlay) {
      text = "faint";
    } else if (ruling === "correct") {
      blob(s).fill({ color: theme.ink });
      text = "paper";
    } else if (ruling === "wrong") {
      blob(s).fill({ color: theme.paper });
      this.strike(g, s);
    } else if (ruling === "passed") {
      blob(s * 0.88).stroke({ width: Math.max(1, s * 0.15), color: theme.ink });
    } else {
      // Nothing to see, but a finger still has to find it, and with the
      // letters gone there has to be something left to count.
      if (this.lettering < 1)
        blob(s * 0.3).fill({ color: theme.ink, alpha: 1 - this.lettering });
    }

    // Drawn outside the letter so it survives the ring of the one on table.
    if (this.selected) {
      blob(s * scale + s * 0.32).stroke({
        width: Math.max(2, s * 0.16),
        color: theme.red,
      });
    }

    if (this.onTable && this.pulse > 0) {
      blob(s * (scale + 0.16 + 0.3 * this.pulse)).stroke({
        width: Math.max(1, s * 0.12),
        color: theme.ink,
        alpha: 0.6 * (1 - this.pulse),
      });
    }

    this.caption.style.fill = theme[text];
    this.caption.alpha = this.lettering;
    this.caption.scale.set(scale);
  }

  /** Crossed out by hand: one stroke, a little longer than the paper. */
  private strike(g: Graphics, s: number): void {
    g.moveTo(-s * 0.95, s * 0.7)
      .lineTo(s * 0.95, -s * 0.72)
      .stroke({ width: Math.max(1.5, s * 0.2), color: theme.red });
  }
}

/** m:ss, or s.t under ten seconds where tenths start to matter. */
export function clockLabel(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  if (total < 10) return total.toFixed(1);
  const mins = Math.floor(total / 60);
  const secs = Math.ceil(total % 60);
  // Ceil can roll 59.6 up to 60; carry it rather than printing "1:60".
  return secs === 60
    ? `${mins + 1}:00`
    : `${mins}:${secs.toString().padStart(2, "0")}`;
}

function label(size: number, fill: number, fontFamily: string): Text {
  const text = new Text({
    text: "",
    style: new TextStyle({
      fontFamily,
      fontSize: size,
      // The slab has one weight, and a faked bold would fill its holes.
      fontWeight: fontFamily === fonts.slab ? "400" : "700",
      fill,
      align: "center",
    }),
  });
  text.anchor.set(0.5);
  return text;
}

/** This size, or whatever smaller one keeps the text inside `room`. */
export function shrink(text: Text, size: number, room: number): void {
  setSize(text, size);
  if (room > 0 && text.width > room)
    setSize(text, Math.max(5, (size * room) / text.width));
}

function setSize(text: Text, size: number): void {
  if (text.style.fontSize === size) return;
  text.style.fontSize = size;
}
