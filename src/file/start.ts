import { startTheme } from "../themeSwitch";
import { fileId, unpack } from "./file";

/** One page of the file, instead of the router. */
export function start(path: string, mount: (root: HTMLElement) => void): void {
  startTheme(path);
  const root = document.getElementById("app")!;
  if (!fileId) {
    root.textContent = "Aquest fitxer no porta cap sessió.";
    return;
  }
  try {
    unpack();
  } catch (err) {
    console.error("[file] could not unpack", err);
    root.textContent =
      "Aquest navegador no em deixa desar res. Obre el fitxer amb Chrome o Edge, en una finestra normal.";
    return;
  }
  mount(root);
}
