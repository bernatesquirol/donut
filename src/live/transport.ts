import type { AppConfig } from "../config";
import { fileKey, IN_FILE } from "../file/file";
import { FirebaseTransport, firebaseConfigured } from "../persistence/firebase";
import { isOffline } from "../show/offlineFlag";
import { LocalTransport } from "./localTransport";
import type { LiveTransport } from "./types";

/**
 * Pick a transport. Firebase when it is configured, this browser when it is
 * not — so every live screen works on a fresh clone, it just only works on
 * one machine. Callers read `.label` to say which they got rather than
 * branching on it.
 */
export function createTransport(config: AppConfig): LiveTransport {
  if (config.live.trial) return new LocalTransport("donut.trial.live.");
  if (IN_FILE) return new LocalTransport(`${fileKey}.live.`);
  const fb = config.live.firebase;
  if (firebaseConfigured(fb) && isOffline())
    return new LocalTransport("donut.offline.live.");
  return firebaseConfigured(fb)
    ? new FirebaseTransport(fb, config.live.root)
    : new LocalTransport();
}
