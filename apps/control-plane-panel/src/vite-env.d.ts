/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Which control plane the build is for (`production`, `staging`); unset on a developer's machine. */
  readonly VITE_CP_ENVIRONMENT?: string
}
