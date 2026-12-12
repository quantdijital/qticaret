/**
 * Stands in for `@huggingface/transformers` in the store app's build
 * (vite.config.ts aliases it there): the app listens with the phone's own
 * recogniser and never starts Whisper, so its 27 MB WebAssembly stays out
 * of the app. Should the worker ever run there, its load fails and the
 * person sees the download error.
 */

export const env = { backends: { onnx: {} } }

export const pipeline = (): Promise<never> =>
  Promise.reject(new Error("Whisper is not part of the store app"))
