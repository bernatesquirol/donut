import { useEffect, useState } from "preact/hooks";
import type { Db } from "./db";

/**
 * Whole seconds left until `endsAt` (server time), 0 once it has passed, or
 * null when there is no limit (or not known yet: a clock that is off must not
 * end the time early). Every screen counts to the same moment by the
 * server's clock, so a phone with its clock wrong still agrees with the rest.
 */
export function useCountdown(db: Db, endsAt: number): number | null {
  const [offset, setOffset] = useState<number | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void db.serverOffset().then((ms) => {
      if (!cancelled) setOffset(ms);
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  useEffect(() => {
    if (!endsAt || offset === null) return;
    const timer = setInterval(() => {
      tick((n) => n + 1);
      if (Date.now() + offset >= endsAt) clearInterval(timer);
    }, 200);
    return () => clearInterval(timer);
  }, [endsAt, offset]);

  if (!endsAt || offset === null) return null;
  return Math.max(0, Math.ceil((endsAt - Date.now() - offset) / 1000));
}
