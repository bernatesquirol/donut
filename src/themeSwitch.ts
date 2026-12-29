import { loadConfig } from "./config";
import { palettes, setPalette, type ThemeName } from "./theme";

type Site = keyof ReturnType<typeof loadConfig>["theme"];

let site: Site = "other";
let current: ThemeName = "dark";
const listeners = new Set<(now: ThemeName, before: ThemeName) => void>();

/** Remembered per site: the screen and the admin often share a browser. */
const key = () => `donut.theme.${site}`;

const named = (value: string | null): ThemeName =>
  value === "light" ? "light" : "dark";

/**
 * Dress a site, before it draws anything, and give it its button. The theme
 * is the link's, else the one chosen here last time, else the config's.
 */
export function startTheme(path: string): void {
  const name = path.slice(1);
  const config = loadConfig().theme;
  site = name in config ? (name as Site) : "other";

  const inLink = new URLSearchParams(location.search).has(`theme.${site}`);
  const chosen = inLink ? null : localStorage.getItem(key());
  document.documentElement.dataset.site = site;
  // The big screen is dark on real black, as in public/style.css.
  if (site === "screen") palettes.dark.bg = 0x000000;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "theme-button";
  const show = (theme: ThemeName) => {
    const before = current;
    current = theme;
    document.documentElement.dataset.theme = theme;
    setPalette(theme);
    const label = theme === "light" ? "Tema fosc" : "Tema clar";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = theme === "light" ? MOON : SUN;
    if (before !== theme) for (const tell of listeners) tell(theme, before);
  };
  button.onclick = () => {
    const next = current === "light" ? "dark" : "light";
    localStorage.setItem(key(), next);
    show(next);
    // Or the next space, which starts a clock, would press it again.
    button.blur();
  };
  show(chosen ? named(chosen) : named(config[site]));
  document.body.append(button);
}

/** Hear about every switch. Returns how to stop. */
export function onTheme(
  tell: (now: ThemeName, before: ThemeName) => void,
): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

const icon = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
  `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ` +
  `aria-hidden="true">${body}</svg>`;
const SUN = icon(
  `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4` +
    `M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`,
);
const MOON = icon(`<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>`);
