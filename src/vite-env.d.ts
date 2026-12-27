/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Presign endpoint baked in at build time; see config.persistence. */
  readonly VITE_PRESIGN_ENDPOINT?: string;
  /** This computer's network address, set by vite.config.ts in dev only. */
  readonly VITE_LAN_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
