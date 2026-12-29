import type { LiveMatch } from "../live/types";
import type { Photos } from "../show/photos";
import type { Player, Stage } from "../show/types";

/**
 * `/screen?preview=on`, inside the admin: draws what it is given instead of
 * the session that is open, so trying a screen out never touches the show.
 */
export interface PreviewScene {
  stage: Stage;
  photos: Photos;
  players: Record<string, Player>;
  answers: number;
  /** The donut's board, standing still. */
  donut: LiveMatch | null;
}

/** From the frame to the admin: it is there, send it something. */
export const PREVIEW_READY = "donut-preview-ready";

export const isPreview = () =>
  new URLSearchParams(location.search).get("preview") === "on";
