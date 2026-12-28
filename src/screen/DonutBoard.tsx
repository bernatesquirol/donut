import { useEffect, useRef } from "preact/hooks";
import type { AppConfig } from "../config";
import { createBoard, type BoardHandle } from "../game/board";
import { ClientSession } from "../live/session";
import { createTransport } from "../live/transport";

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
}) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<BoardHandle | null>(null);
  const swapped = useRef(props.swapped);
  swapped.current = props.swapped;

  useEffect(
    () => board.current?.scene.setSwapped(props.swapped),
    [props.swapped],
  );

  useEffect(() => {
    if (!props.room) return;
    let disposed = false;
    let cleanup = () => {};

    void createBoard(host.current!, props.config).then(async (made) => {
      if (disposed) {
        made.destroy();
        return;
      }
      board.current = made;
      made.scene.setSwapped(swapped.current);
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
      cleanup();
    };
  }, [props.room]);

  return <div class="bs-donut" ref={host} />;
}
