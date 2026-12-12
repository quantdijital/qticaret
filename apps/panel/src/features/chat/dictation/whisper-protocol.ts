/*
 * What the page and the speech model's worker say to each other
 * (`whisper.worker.ts`). The model runs in the worker so the page never
 * waits on it; the audio goes in as 16 kHz mono samples and comes back as
 * words. Nothing leaves the browser but the model's own download.
 */

/** The model: Whisper small, the smallest that writes Turkish well enough to send. */
export const WHISPER_MODEL = "onnx-community/whisper-small"

/**
 * The model's files at one commit, never `main`: what was checked is what
 * runs, and a mirror (`VITE_ASR_MODEL_BASE`) holds exactly these files.
 * Move it on purpose, with the mirror (docs/25).
 */
export const WHISPER_REVISION = "36050c46d777d46dc4b5f43f6d90574fc38f8732"

/** Whisper hears 16 kHz mono. */
export const WHISPER_RATE = 16_000

export type ToWorker =
  /** Fetch the model (from the browser's cache after the first time) and get it ready. */
  | { type: "load" }
  /** Write down what was said; `id` pairs the answer with the request. */
  | { type: "transcribe"; id: number; audio: Float32Array }

export type FromWorker =
  /** The model's download so far, 0–100 (the first time only; a cached model is quick). */
  | { type: "progress"; percent: number }
  | { type: "ready" }
  | { type: "text"; id: number; text: string }
  /** `load`: the model could not be fetched or started; `transcribe`: the audio could not be read. */
  | { type: "error"; stage: "load" | "transcribe"; id?: number }
