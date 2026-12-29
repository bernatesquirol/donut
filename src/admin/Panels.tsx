import type { ComponentChildren } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";

/**
 * Directe's boxes, which the admin can drag to wherever suits the desk. Where
 * they were left is remembered in this browser, for every session.
 */
type Place = { x: number; y: number };

const KEY = "donut.live.panels";

function load(): Record<string, Place> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export interface Desk {
  moving: boolean;
  setMoving: (on: boolean) => void;
  places: Record<string, Place>;
  /** `keep`: let go, so it can be remembered. */
  move: (id: string, place: Place, keep: boolean) => void;
  restore: () => void;
}

export function useDesk(): Desk {
  const [moving, setMoving] = useState(false);
  const [places, setPlaces] = useState(load);
  const latest = useRef(places);
  return useMemo(
    () => ({
      moving,
      setMoving,
      places,
      move(id, place, keep) {
        latest.current = { ...latest.current, [id]: place };
        setPlaces(latest.current);
        if (keep) localStorage.setItem(KEY, JSON.stringify(latest.current));
      },
      restore() {
        latest.current = {};
        setPlaces({});
        localStorage.removeItem(KEY);
      },
    }),
    [moving, places],
  );
}

export function Panel(props: {
  id: string;
  desk: Desk;
  class?: string;
  children: ComponentChildren;
}) {
  const { id, desk } = props;
  const at = desk.places[id] ?? { x: 0, y: 0 };
  const from = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const [held, setHeld] = useState(false);

  const place = (e: PointerEvent): Place => ({
    x: e.clientX - from.current!.x,
    y: e.clientY - from.current!.y,
  });
  const release = (e: PointerEvent) => {
    if (from.current?.pointer !== e.pointerId) return;
    desk.move(id, place(e), true);
    from.current = null;
    setHeld(false);
  };

  return (
    <section
      class={`card panel ${desk.moving ? "moving" : ""} ${held ? "held" : ""} ${props.class ?? ""}`}
      style={{
        transform: at.x || at.y ? `translate(${at.x}px, ${at.y}px)` : undefined,
      }}
    >
      {desk.moving && (
        <div
          class="panel-handle"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            from.current = {
              pointer: e.pointerId,
              x: e.clientX - at.x,
              y: e.clientY - at.y,
            };
            setHeld(true);
          }}
          onPointerMove={(e) => {
            if (from.current?.pointer === e.pointerId)
              desk.move(id, place(e), false);
          }}
          onPointerUp={release}
          onPointerCancel={release}
        >
          MOU
        </div>
      )}
      {props.children}
    </section>
  );
}
