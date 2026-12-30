import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { loadConfig, type AppConfig } from "../config";
import { timeLimitOf } from "../doc/types";
import { Sfx } from "../game/audio";
import {
  Match,
  type MatchEvent,
  type MatchOptions,
  type SavedRound,
} from "../game/match";
import { redactionForAudience, viewOf, type Redaction } from "../game/view";
import { HostSession } from "../live/session";
import { createTransport } from "../live/transport";
import { roomPath } from "../live/types";
import { WARN_AT, type CuePlayer } from "../show/cues";
import {
  DONUT_SECONDS,
  type DonutGame,
  type DonutProgress,
  type Show,
} from "../show/types";

/** Whose letter is on the table: "0/C". What a public question is about. */
export function letterOf(m: Match): string {
  return `${m.snapshot.turn}/${m.entry?.letter ?? ""}`;
}

/**
 * The script's rule unless the show says otherwise: a wrong answer costs the
 * letter, not the turn.
 */
export function donutConfig(show: Show): AppConfig {
  const config = loadConfig();
  config.game.strikes = show.settings.donutWrongHandsOver ? 1 : 1000;
  return config;
}

/**
 * What the show's donut lets out of the admin: "Conté la A" when it does, and
 * never the clue. That one is only read aloud.
 */
export function donutRedaction(config: AppConfig): Redaction {
  return { ...redactionForAudience(config), clue: false, onlyContains: true };
}

/** How often a running clock is written down, for a reload in the middle. */
const KEEP_EVERY = 2000;

export interface RoundEvents {
  /** Points, room and the round itself, to keep. `quiet`: only the time. */
  onProgress: (patch: Partial<DonutProgress>, quiet: boolean) => void;
  /** A letter was ruled; `running`, and the clock goes on to the next. */
  onRuled: (question: string, running: boolean) => void;
  /** A letter was passed: it comes back later, so nothing is revealed. */
  onPassed: (question: string) => void;
  /** The clock starts: the board has to be in sight. */
  onStart: () => void;
}

/**
 * The donut's round, run by the admin: the rules, the clock, the sounds and
 * the live room the big screen follows, and nothing drawn. `/donut` has the
 * same rules and keys around a canvas; see game/console.ts.
 */
export class Round {
  readonly match: Match;
  readonly room: string;
  private session: HostSession;
  private sfx: Sfx;
  private timer = 0;
  private kept = 0;

  constructor(
    private show: Show,
    private game: DonutGame,
    saved: SavedRound | null,
    private cues: CuePlayer,
    private on: () => RoundEvents,
    private redraw: () => void,
  ) {
    const config = donutConfig(show);
    this.sfx = new Sfx(config.game.volume);
    this.room = roomPath(game.doc.id, game.doc.liveKey);
    this.session = new HostSession(
      createTransport(config),
      this.room,
      game.title,
    );
    this.match = new Match(this.doc, this.options);
    this.match.load(this.doc, this.options, saved);
    this.match.onChange = () => this.changed();
    this.match.onEvent = (event) => this.heard(event);
  }

  get gameId(): string {
    return this.game.id;
  }

  private get doc() {
    return {
      ...this.game.doc,
      title: this.game.title || this.game.doc.title,
      timeLimit: this.show.settings.donutSeconds || DONUT_SECONDS,
    };
  }

  private get options(): MatchOptions {
    const { game } = donutConfig(this.show);
    return {
      timeLimit: timeLimitOf(this.doc, game.timeLimit),
      strikeLimit: game.strikes,
      warnAt: game.warnAt,
    };
  }

  async open(): Promise<void> {
    await this.session.open();
    // The wall clock is what counts; this is only how often it is looked at.
    this.timer = window.setInterval(() => {
      this.match.tick();
      if (!this.match.snapshot.running) return;
      if (Date.now() - this.kept < KEEP_EVERY) return;
      this.kept = Date.now();
      this.on().onProgress({ round: this.match.save() }, true);
    }, 100);
    this.changed();
  }

  /** The session has been edited: carry on with what it says now. */
  edit(show: Show, game: DonutGame): void {
    this.show = show;
    this.game = game;
    this.match.load(this.doc, this.options, this.match.save());
  }

  /** Browsers only let a page sound after a key or a click. */
  unlock(): void {
    this.sfx.unlock();
  }

  get muted(): boolean {
    return this.sfx.muted;
  }

  toggleMute(): void {
    this.sfx.toggleMute();
    this.redraw();
  }

  close(): void {
    // Stopped, not left running on the big screen with nobody minding it.
    this.match.stop();
    clearInterval(this.timer);
  }

  private changed(): void {
    const { match } = this;
    const config = donutConfig(this.show);
    this.session.publish(
      viewOf(match.snapshot, this.doc, config, donutRedaction(config)),
      match.clock,
    );
    const [a, b] = match.snapshot.seats;
    this.on().onProgress(
      {
        room: this.room,
        correct: [a?.correct ?? 0, b?.correct ?? 0],
        round: match.save(),
      },
      false,
    );
    this.redraw();
  }

  private heard(event: MatchEvent): void {
    const { match, cues } = this;
    const on = this.on();
    if (event === "start") on.onStart();
    if (event === "pass") on.onPassed(letterOf(match));
    // Reported before the match moves on, so this is still the letter.
    if (event === "correct" || event === "wrong")
      on.onRuled(letterOf(match), match.snapshot.running);
    if (this.muted) return;
    // It ticks through its last seconds; one of them is the show's warning.
    if (
      event === "tick" &&
      Math.ceil(match.seat.remainingMs / 1000) === WARN_AT
    )
      return cues.play("warning");
    if (
      (event === "correct" || event === "wrong" || event === "timeup") &&
      (cues.off(event) || cues.custom(event))
    )
      return cues.play(event);
    this.sfx.cue(event);
  }
}

/**
 * The show's donut, for as long as Directe is open and whatever prova is on.
 * `run` tells one start of the session from the next; empty, there is none.
 */
export function useRound(
  show: Show,
  game: DonutGame | null,
  run: string,
  saved: () => SavedRound | null,
  cues: CuePlayer,
  events: RoundEvents,
): Round | null {
  const [round, setRound] = useState<Round | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const latest = useRef({ events, run });
  latest.current = { events, run };

  useEffect(() => {
    if (!game || !run) return;
    const made = new Round(
      show,
      game,
      saved(),
      cues,
      () => ({
        ...latest.current.events,
        // Closing the last run must not write its round into the new one.
        onProgress: (patch, quiet) => {
          if (latest.current.run === run)
            latest.current.events.onProgress(patch, quiet);
        },
      }),
      () => redraw(0),
    );
    const leave = () => made.close();
    window.addEventListener("pagehide", leave);
    void made.open();
    setRound(made);
    return () => {
      window.removeEventListener("pagehide", leave);
      made.close();
      setRound(null);
    };
  }, [game?.id, game?.doc.id, run]);

  // Only what the round is made of: the rest of the show changes too.
  const { donutSeconds, donutWrongHandsOver } = show.settings;
  useEffect(() => {
    if (round && game && round.gameId === game.id) round.edit(show, game);
  }, [game?.doc, game?.title, donutSeconds, donutWrongHandsOver]);

  return round;
}
