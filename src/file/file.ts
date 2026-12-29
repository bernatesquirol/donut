/**
 * The show in one file: `offline.html`, made by offlineFile.ts at the root,
 * with the admin, the big screen and a session inside. It is opened from the
 * disk, with no server and no network, and is a session of its own: what is
 * done in it stays in that browser.
 */
export const IN_FILE = import.meta.env.VITE_FILE === "yes";

/** What the admin puts in the file when it is downloaded. */
export interface FileSession {
  /** Of this download: two files, even of one session, do not mix. */
  id: string;
  /** The database it starts from. */
  tree: Record<string, unknown>;
}

/** Where the session goes, empty until it is downloaded. See offlineFile.ts. */
export const SESSION_SLOT =
  '<script type="application/json" id="donut-session">null</script>';

function read<T>(id: string): T | null {
  const text = document.getElementById(id)?.textContent;
  return text ? (JSON.parse(text) as T) : null;
}

const session = IN_FILE ? read<FileSession>("donut-session") : null;
const assets = IN_FILE
  ? (read<Record<string, string>>("donut-assets") ?? {})
  : {};

export const fileId = session?.id ?? "";
/** Where in localStorage it lives: browsers share it between all files. */
export const fileKey = `donut.file.${fileId}`;

/** An address of the site, inside the file. */
export function fileLink(path: string): string {
  if (assets[path]) return assets[path];
  const [page, query] = path.split("?");
  const here = location.href.replace(/[?#].*$/, "");
  return `${here}?page=${page.slice(1)}${query ? `&${query}` : ""}`;
}

/** The first time it is opened, the session as it was downloaded. */
export function unpack(): void {
  if (session && localStorage.getItem(fileKey) === null)
    localStorage.setItem(fileKey, JSON.stringify(session.tree));
}
