import { useEffect, useRef } from "preact/hooks";
import type { AppConfig } from "../config";
import { createBoard } from "../game/board";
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
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!props.room) return;
    let disposed = false;
    let cleanup = () => {};

    void createBoard(host.current!, props.config).then(async (board) => {
      if (disposed) {
        board.destroy();
        return;
      }
      const session = new ClientSession(
        createTransport(props.config),
        props.room,
      );
      board.onFrame = () => {
        if (session.joined) board.scene.setClocks(session.clocks());
      };
      await session.open(() => {
        const view = session.view();
        if (!view) return;
        board.scene.setTitle(props.title);
        board.scene.setHint("");
        // Before the state, so the first board drawn is already the right size.
        board.scene.setSpotlight(view.result ? null : view.turn);
        board.scene.setState(view);
      });
      cleanup = () => {
        session.close();
        board.destroy();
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
