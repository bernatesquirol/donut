/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Presign endpoint baked in at build time; see config.persistence. */
  readonly VITE_PRESIGN_ENDPOINT?: string;
  /** This computer's network address, set by vite.config.ts in dev only. */
  readonly VITE_LAN_HOST?: string;
  /** "yes" in the file that runs with no internet: see src/file. */
  readonly VITE_FILE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
