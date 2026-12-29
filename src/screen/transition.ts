import { useCallback, useRef, useState } from "preact/hooks";
import type { Stage } from "../show/types";

/**
 * The light screen between the entrance and the donut: the two contestants,
 * the same page for every prova and ad break.
 */
export function isVersus(stage: Stage): boolean {
  return (
    !!stage.light &&
    !stage.ask &&
    (stage.scene === "break" ||
      (stage.scene === "game" && stage.game?.kind !== "donut"))
  );
}

/** What makes it another screen, and not the same one with something new. */
function screenOf(stage: Stage | null): string {
  if (!stage) return "";
  if (isVersus(stage)) return `${stage.showId}|versus`;
  return [
    stage.showId,
    stage.scene,
    !!stage.light,
    stage.game?.kind,
    stage.game?.title,
    stage.breakLabel,
    stage.ask?.id,
  ].join("|");
}

/**
 * The stage, changed with a crossfade when it is another screen (the timing is
 * in screen.css). Points, clocks and rulings go in at once, as they come. So
 * does everything in a browser without view transitions, or for whoever has
 * asked for less motion.
 */
export function useStage(): [Stage | null, (stage: Stage | null) => void] {
  const [stage, setStage] = useState<Stage | null>(null);
  const latest = useRef<Stage | null>(null);

  const change = useCallback((next: Stage | null) => {
    const same = screenOf(next) === screenOf(latest.current);
    latest.current = next;
    if (
      same ||
      !document.startViewTransition ||
      document.hidden ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setStage(next);
      return;
    }
    const fade = document.startViewTransition(async () => {
      // The newest: another may have come while the old screen was captured.
      setStage(latest.current);
      // Preact draws in a microtask: by the next task it is on the page.
      await new Promise((done) => setTimeout(done));
    });
    // Cut short by the next one: nothing to do about it.
    fade.ready.catch(() => {});
    fade.finished.catch(() => {});
  }, []);

  return [stage, change];
}
