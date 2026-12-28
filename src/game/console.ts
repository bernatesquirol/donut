import type { AppConfig } from "../config";
import type { GameDoc } from "../doc/types";
import { HostSession } from "../live/session";
import { createTransport } from "../live/transport";
import { roomPath } from "../live/types";
import { Confirm } from "../ui/Confirm";
import { KeyGuide } from "../ui/KeyGuide";
import { Sfx } from "./audio";
import { bindKeyboard, guideRows } from "./controls";
import { createGame, type GameHandle } from "./game";
import type { MatchEvent, MatchState } from "./match";
import { redactionForAudience, viewOf } from "./view";

export interface ConsoleOptions {
  config: AppConfig;
  doc: GameDoc;
  /** After every change, once it has been published. */
  onState?: (state: MatchState) => void;
  /** Everything that happens in the match, muted or not. */
  onEvent?: (event: MatchEvent) => void;
  /** Play this event's sound instead of the built-in one: true if it did. */
  onCue?: (event: MatchEvent) => boolean;
  /** Words for the card on the way in. */
  intro?: string;
}

export interface ConsoleHandle {
  game: GameHandle;
  /** The live room the contestants' screens and the big screen follow. */
  room: string;
  destroy(): void;
}

/**
 * The host's console — the scene, the rules, the keyboard, the cues and the
 * live room — booted into any element.
 *
 * Route `/` puts it full-screen; the admin screen puts it in its donut panel.
 * This file is the only place the halves meet: `match.ts` has the rules,
 * `Scene.ts` draws them, `controls.ts` names the keys.
 */
export async function startConsole(
  host: HTMLElement,
  opts: ConsoleOptions,
): Promise<ConsoleHandle> {
  const { config, doc } = opts;

  // The live room, so the contestants' screens can follow along. Built before
  // the game so the very first state is published too.
  const room = roomPath(doc.id, doc.liveKey);
  const transport = createTransport(config);
  const session = new HostSession(transport, room, doc.title);
  await session.open();

  /**
   * What the contestants' screens are allowed to see. Deliberately not
   * `redactionFor(config)`: the host's own answer toggle must not be able to
   * push answers onto someone else's screen, and the host reads ahead —
   * a contestant seeing a clue they have not been asked yet would be reading
   * ahead too.
   */
  const forContestants = redactionForAudience(config);

  const game = await createGame(host, {
    config,
    doc,
    onChange: (state) => {
      session.publish(
        viewOf(state, doc, config, forContestants),
        game.match.clock,
      );
      opts.onState?.(state);
    },
  });

  // The opening state: a contestant screen opened first should see the board
  // waiting, not an empty room.
  session.publish(
    viewOf(game.match.snapshot, doc, config, forContestants),
    game.match.clock,
  );
  const sfx = new Sfx(config.game.volume);

  // The rules report; the cues are this file's business, so `/view` and the
  // creator preview can run the same match in silence.
  game.match.onEvent = (event) => {
    opts.onEvent?.(event);
    if (!sfx.muted && opts.onCue?.(event)) return;
    sfx.cue(event);
  };

  const guide = new KeyGuide(guideRows(config));
  // Added last, so it is over the key card as well as over the stage.
  const confirm = new Confirm();
  game.app.stage.addChild(guide, confirm);

  function sizeOverlays(): void {
    const { width, height } = game.app.screen;
    guide.resize(width, height);
    confirm.resize(width, height);
  }
  game.app.renderer.on("resize", sizeOverlays);
  sizeOverlays();

  /**
   * `R`, which is the one key that cannot be taken back: `reset` empties the
   * undo history along with the round.
   *
   * The clock stops first. Reading a dialog is not playing, and a contestant
   * whose clock drained while the host decided would have paid for the
   * mis-key either way.
   */
  function askReset(): void {
    game.match.stop();
    confirm.ask(
      {
        title: "Restart the round?",
        detail:
          "Every ruling on both donuts goes and both clocks go back to the " +
          "top. Z cannot take this one back.",
        confirm: "restart",
        cancel: "keep playing",
      },
      (ok) => {
        if (ok) game.match.reset();
      },
    );
  }

  /** Reflect whatever the host has switched off, next to the help key. */
  function writeHint(): void {
    const parts: string[] = [];
    if (!config.game.showAnswer) parts.push("ANSWER HIDDEN");
    if (sfx.muted) parts.push("MUTED");
    if (session.error) parts.push("LIVE FAILING");
    else parts.push(transport.kind === "local" ? "LIVE · LOCAL" : "LIVE");
    parts.push("H  KEYS");
    game.scene.setHint(parts.join("  ·  "));
  }

  function openGuide(): void {
    // Opening the card mid-round would otherwise read as a stealth timeout.
    game.match.stop();
    guide.setHeader("KEYS", "ANY KEY OR A TAP TO CLOSE");
    guide.show();
  }

  function closeGuide(): void {
    // The one gesture the browser gives us to start the audio context with.
    sfx.unlock();
    guide.hide();
  }

  guide.onDismiss = closeGuide;
  guide.setHeader(
    doc.title || "Donut",
    opts.intro ?? "THE ALPHABET GAME · TAP OR PRESS ANY KEY TO START",
  );
  guide.show();

  // Registered before `bindKeyboard`, and it stops the event dead: while
  // either card is up the keyboard belongs to the card, not to a letter
  // nobody has been asked yet.
  function onCardKey(e: KeyboardEvent): void {
    if (!confirm.open && !guide.open) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // The confirm sits over the guide, so it answers first. Every key is an
    // answer — `Y` is yes and the rest are no — and the guide's rule is the
    // same shape: any key closes it.
    if (confirm.open) confirm.handleKey(e.key);
    else closeGuide();
  }
  window.addEventListener("keydown", onCardKey);

  const unbind = bindKeyboard({
    match: game.match,
    config,
    toggleAnswer() {
      config.game.showAnswer = !config.game.showAnswer;
      game.refresh();
      writeHint();
    },
    toggleMute() {
      sfx.toggleMute();
      writeHint();
    },
    showGuide: openGuide,
    confirmReset: askReset,
  });

  writeHint();

  return {
    game,
    room,
    destroy() {
      window.removeEventListener("keydown", onCardKey);
      unbind();
      game.destroy();
    },
  };
}
