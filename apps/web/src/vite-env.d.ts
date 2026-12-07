/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the game server listens. Defaults to http://localhost:3001. */
  readonly VITE_SERVER_URL?: string;
}
