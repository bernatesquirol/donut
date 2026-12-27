import { useEffect, useRef, useState } from "preact/hooks";
import type { Db } from "../show/db";
import { loadShow, saveShow, upgrade, type ShowSummary } from "../show/store";
import type { Show } from "../show/types";

/** Quiet time after the last change before it goes to the database. */
const WAIT = 1000;
/** And after a save that failed. */
const RETRY = 8000;

export type SaveState = "saved" | "pending" | "saving" | "failed" | "conflict";

/** A change the database does not have yet, and what it was made on top of. */
interface Draft {
  show: Show;
  base: string;
}

const draftKey = (id: string) => `donut.draft.${id}`;

function readDraft(id: string): Draft | null {
  try {
    const json = localStorage.getItem(draftKey(id));
    if (!json) return null;
    const draft = JSON.parse(json) as Draft;
    return { ...draft, show: upgrade(draft.show) };
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft): void {
  try {
    localStorage.setItem(draftKey(draft.show.id), JSON.stringify(draft));
  } catch {
    // A full disk costs the safety net, not the edit.
  }
}

export function dropDraft(id: string): void {
  localStorage.removeItem(draftKey(id));
}

/** Everything but the time stamp, which changes on every save. */
function content(show: Show): string {
  return JSON.stringify({ ...show, updatedAt: "" });
}

/**
 * The show being prepared, which saves itself.
 *
 * A change is written to this browser as it is made and to the database once
 * the typing stops, so neither a reload nor a lost connection loses it: the
 * draft is picked up the next time the show is opened here.
 *
 * Versions are told apart by their `updatedAt`. One this tab neither loaded
 * nor wrote came from another admin: with nothing unsaved it is simply
 * loaded, and otherwise saving stops until somebody picks one.
 */
export function useShow(db: Db, id: string, shows: ShowSummary[]) {
  const [show, setShow] = useState<Show | null>(null);
  /** `content` of what the database has. */
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const latest = useRef<Show | null>(null);
  /** The version the edits are on top of. */
  const base = useRef("");
  const known = useRef(new Set<string>());
  const writing = useRef<Promise<void> | null>(null);
  const loads = useRef(0);

  const loaded = !!show && show.id === id;
  const dirty = loaded && content(show) !== saved;
  const remote = shows.find((s) => s.id === id)?.updatedAt ?? "";
  const foreign = loaded && !!remote && !known.current.has(remote);
  const conflict = foreign && dirty;

  function put(next: Show | null): void {
    latest.current = next;
    setShow(next);
  }

  /**
   * `opening` picks up a draft left here. Following a newer version does not:
   * any draft there is then belongs to another tab, still being typed in.
   */
  async function load(opening: boolean): Promise<void> {
    const turn = ++loads.current;
    const before = latest.current;
    const stored = await loadShow(db, id);
    // Another load started, or somebody typed while this one was on its way.
    if (turn !== loads.current || latest.current !== before) return;
    setFailed(false);
    setSaved(stored ? content(stored) : "");
    const draft = opening ? readDraft(id) : null;
    if (stored && draft && content(draft.show) !== content(stored)) {
      // If the stored one has moved on since, it is not `known`, and that
      // is what raises the conflict.
      base.current = draft.base;
      known.current.add(draft.base);
      put(draft.show);
      return;
    }
    if (opening) dropDraft(id);
    base.current = stored?.updatedAt ?? "";
    known.current.add(base.current);
    put(stored);
  }

  useEffect(() => {
    put(null);
    if (id) void load(true);
    return () => {
      loads.current++;
    };
  }, [id]);

  useEffect(() => {
    if (foreign && !dirty) void load(false);
  }, [remote, foreign, dirty]);

  function change(next: Show): void {
    put(next);
    writeDraft({ show: next, base: base.current });
  }

  /** Save now. The show is the one on screen at the call, not at the write. */
  async function save(): Promise<void> {
    const s = latest.current;
    if (!s) return;
    while (writing.current) await writing.current;
    const stamp = new Date().toISOString();
    known.current.add(stamp);
    setSaving(true);
    writing.current = (async () => {
      try {
        await saveShow(db, { ...s, updatedAt: stamp });
        const draft = readDraft(s.id);
        if (draft && content(draft.show) === content(s)) dropDraft(s.id);
        else if (draft) writeDraft({ ...draft, base: stamp });
        if (latest.current?.id === s.id) {
          base.current = stamp;
          setSaved(content(s));
          setFailed(false);
        }
      } catch (err) {
        console.warn("[admin] save failed", err);
        if (latest.current?.id === s.id) setFailed(true);
      }
    })();
    await writing.current;
    writing.current = null;
    setSaving(false);
  }

  useEffect(() => {
    if (!dirty || saving || conflict) return;
    const timer = setTimeout(() => void save(), failed ? RETRY : WAIT);
    return () => clearTimeout(timer);
  }, [show, dirty, saving, conflict, failed]);

  // Leaving the tab is as good a moment as any, and may be the last one.
  const flush = useRef(() => {});
  flush.current = () => {
    if (dirty && !conflict) void save();
  };
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") flush.current();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  const state: SaveState = conflict
    ? "conflict"
    : saving
      ? "saving"
      : failed && dirty
        ? "failed"
        : dirty
          ? "pending"
          : "saved";

  return {
    show: loaded ? show : null,
    state,
    change,
    save,
    /** Save if there is anything to save; for moving to another show. */
    flush: () => flush.current(),
    /** Any write under way, so a deleted show is not written back. */
    settled: async () => {
      while (writing.current) await writing.current;
    },
    /** Settle a conflict: the other version, or this one. */
    takeTheirs: () => {
      dropDraft(id);
      void load(true);
    },
    keepMine: () => {
      known.current.add(remote);
      void save();
    },
  };
}
