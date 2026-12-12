// The panel's own build-time settings (Vite exposes only `VITE_*`)
interface ImportMetaEnv {
  /** The storefront's origin for the theme editor's preview frame (adr/0049); a development default otherwise. A production build without it keeps the live preview (adr/0065) off. */
  readonly VITE_STOREFRONT_ORIGIN?: string
  /** The theme editor's live preview (adr/0065); `false` falls back to a signed link per save. On by default. */
  readonly VITE_EDITOR_BRIDGE?: string
  /** `app` in the Capacitor app's build (`vite build --mode app`, adr/0094); the web panel otherwise. */
  readonly VITE_TARGET?: string
  /** The app's entry gate on the control plane (`https://cp.<platform>`, adr/0094 Ek §5); app build only. */
  readonly VITE_APP_ENTRY_URL?: string
  /** Where the dictation's Whisper model is mirrored (`https://files.<domain>/models/`, docs/25); Hugging Face when unset (development). */
  readonly VITE_ASR_MODEL_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
