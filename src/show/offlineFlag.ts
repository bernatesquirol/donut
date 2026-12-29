/** The switch of offline mode, shared by every tab of this browser. */
const KEY = "donut.offline";
const EVENT = "donut-offline";

export function isOffline(): boolean {
  return localStorage.getItem(KEY) === "yes";
}

export function setOffline(on: boolean): void {
  if (on) localStorage.setItem(KEY, "yes");
  else localStorage.removeItem(KEY);
  // `storage` only fires in the other tabs.
  window.dispatchEvent(new Event(EVENT));
}

export function watchOffline(cb: () => void): () => void {
  const hear = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) cb();
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", hear);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", hear);
  };
}
