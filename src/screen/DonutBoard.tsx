import { useEffect, useRef, useState } from "preact/hooks";
import type { AppConfig } from "../config";
import { createBoard, type BoardHandle } from "../game/board";
import { viewOfLive } from "../live/project";
import { ClientSession } from "../live/session";
import { createTransport } from "../live/transport";
import type { LiveMatch } from "../live/types";

/**
 * Both donuts, live, the way `/play` draws them — following the room the
 * admin's console publishes to. The big one is whoever is playing, and it
 * changes hands with the turn; once the round is over they are equal again.
 */
export function DonutBoard(props: {
  config: AppConfig;
  room: string;
  title: string;
  swapped: boolean;
  /** Draw this and follow nothing: a preview. */
  still?: LiveMatch | null;
}) {
  /** Until there is a donut to draw the screen is empty; then it fades in. */
  const [drawn, setDrawn] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<BoardHandle | null>(null);
  const swapped = useRef(props.swapped);
  swapped.current = props.swapped;

  useEffect(
    () => board.current?.scene.setSwapped(props.swapped),
    [props.swapped],
  );

  useEffect(() => {
    const { still } = props;
    if (!props.room && !still) return;
    let disposed = false;
    let cleanup = () => {};

    void createBoard(host.current!, props.config).then(async (made) => {
      if (disposed) {
        made.destroy();
        return;
      }
      board.current = made;
      made.scene.setSwapped(swapped.current);
      if (still) {
        const view = viewOfLive(still, 0);
        made.scene.setTitle(props.title);
        made.scene.setHint("");
        made.scene.setSpotlight(view.turn);
        made.scene.setState(view);
        made.scene.setClocks(view.seats.map((s) => s.remainingMs));
        setDrawn(true);
        cleanup = () => {
          board.current = null;
          made.destroy();
        };
        return;
      }
      const session = new ClientSession(
        createTransport(props.config),
        props.room,
      );
      made.onFrame = () => {
        if (session.joined) made.scene.setClocks(session.clocks());
      };
      await session.open(() => {
        const view = session.view();
        if (!view) return;
        made.scene.setTitle(props.title);
        made.scene.setHint("");
        // Before the state, so the first board drawn is already the right size.
        made.scene.setSpotlight(view.result ? null : view.turn);
        made.scene.setState(view);
        setDrawn(true);
      });
      cleanup = () => {
        session.close();
        board.current = null;
        made.destroy();
      };
      if (disposed) cleanup();
    });

    return () => {
      disposed = true;
      setDrawn(false);
      cleanup();
    };
  }, [props.room, JSON.stringify(props.still ?? null)]);

  return <div class={`bs-donut ${drawn ? "drawn" : ""}`} ref={host} />;
}
