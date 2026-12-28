import { normalisePath, startRouter, type Route } from "./router";
import { startTheme } from "./themeSwitch";

/**
 * One bundle per surface:
 *
 *   /         every page, and a trial of every game that needs no session
 *   /donut    the host's console (pixi): the keyboard, the clock, the answers;
 *             also /?id=, the links the creator gives
 *   /creator  authoring (preact), writes documents
 *   /view     a published document (preact chrome around the same pixi scene)
 *   /play     one contestant's screen, following the host's live room
 *   /admin    a show: prepare it from the script, then run it
 *   /screen   the big screen behind the stage
 *   /join     a phone in the audience
 *
 * Each route is a dynamic import, so visiting the game never downloads the
 * creator.
 */
const routes: Route[] = [
  {
    path: "/creator",
    load: () => import("./creator/mount"),
  },
  {
    path: "/view",
    load: () => import("./viewer/mount"),
  },
  {
    path: "/play",
    load: () => import("./player/mount"),
  },
  {
    path: "/admin",
    load: () => import("./admin/mount"),
  },
  {
    path: "/screen",
    load: () => import("./screen/mount"),
  },
  {
    path: "/join",
    load: () => import("./join/mount"),
  },
];

const game: Route = { path: "/donut", load: () => import("./game/mount") };
const start: Route = { path: "/", load: () => import("./start/mount") };
routes.push(game);

startTheme(normalisePath(window.location.pathname));
const root = document.getElementById("app")!;
const round = new URLSearchParams(window.location.search).has("id");
void startRouter(root, routes, round ? game : start);
