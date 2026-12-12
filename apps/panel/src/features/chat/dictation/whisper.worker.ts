/// <reference lib="webworker" />
import type { AutomaticSpeechRecognitionPipeline, ProgressInfo } from "@huggingface/transformers"
import { WHISPER_MODEL } from "./whisper-protocol"
import type { FromWorker, ToWorker } from "./whisper-protocol"

/*
 * The speech model's worker: transformers.js with Whisper small, on the
 * graphics card where the browser offers WebGPU, on WebAssembly
 * otherwise. The library is loaded on the first message, so it is never
 * part of the page's own code. The model's files come from Hugging Face
 * once and stay in the browser's cache (Cache API); the ONNX runtime's
 * WebAssembly comes from its pinned jsDelivr path, imported directly
 * (no blob: scripts; the panel's CSP allows exactly that path).
 */

declare const self: DedicatedWorkerGlobalScope

const post = (message: FromWorker) => {
  self.postMessage(message)
}

let ready: Promise<AutomaticSpeechRecognitionPipeline> | null = null

interface GpuAdapter {
  features: { has: (name: string) => boolean }
}

/** WebGPU with half floats: the encoder runs there at half the download; otherwise WebAssembly. */
async function halfFloatGpu(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter: () => Promise<GpuAdapter | null> } }).gpu
  if (gpu === undefined) {
    return false
  }
  try {
    return (await gpu.requestAdapter())?.features.has("shader-f16") ?? false
  } catch {
    return false
  }
}

async function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  const { env, pipeline } = await import("@huggingface/transformers")
  env.allowLocalModels = false
  // The runtime's script is imported from its URL, not turned into a blob: script
  env.useWasmCache = false
  const webgpu = await halfFloatGpu()
  let shown = -1
  const progress = (info: ProgressInfo) => {
    if (info.status !== "progress_total" || info.total <= 0) {
      return
    }
    const percent = Math.min(99, Math.floor((info.loaded / info.total) * 100))
    if (percent !== shown) {
      shown = percent
      post({ type: "progress", percent })
    }
  }
  // The encoder suffers most from quantising: half floats on the graphics card, 8-bit
  // on WebAssembly (which has no fast half floats); the decoder small either way
  return (await pipeline("automatic-speech-recognition", WHISPER_MODEL, {
    device: webgpu ? "webgpu" : "wasm",
    dtype: webgpu
      ? { encoder_model: "fp16", decoder_model_merged: "q4" }
      : { encoder_model: "q8", decoder_model_merged: "q8" },
    progress_callback: progress,
  })) as AutomaticSpeechRecognitionPipeline
}

async function handle(message: ToWorker): Promise<void> {
  if (message.type === "load") {
    ready ??= load()
    try {
      await ready
      post({ type: "ready" })
    } catch {
      ready = null
      post({ type: "error", stage: "load" })
    }
    return
  }
  try {
    ready ??= load()
    const transcriber = await ready
    const output = await transcriber(message.audio, {
      language: "turkish",
      task: "transcribe",
      chunk_length_s: 30,
    })
    const text = (Array.isArray(output) ? output.map((each) => each.text).join(" ") : output.text)
      .replace(/\s+/g, " ")
      .trim()
    post({ type: "text", id: message.id, text })
  } catch {
    post({ type: "error", stage: "transcribe", id: message.id })
  }
}

self.addEventListener("message", (event: MessageEvent<ToWorker>) => {
  void handle(event.data)
})
