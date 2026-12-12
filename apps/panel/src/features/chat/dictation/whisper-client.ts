import type { FromWorker, ToWorker } from "./whisper-protocol"

/*
 * The page's side of the speech model's worker: one worker for the whole
 * panel (the model, once loaded, serves every box), made on the first
 * use and thrown away only when a first download is cancelled.
 */

/** The model could not be fetched or started (a network, a cache, a browser without room). */
export class WhisperLoadError extends Error {}

export interface WhisperClient {
  /** Fetches and starts the model; `onProgress` hears the first download's percent. */
  load: (onProgress?: (percent: number) => void) => Promise<void>
  /** The words of 16 kHz mono samples, in Turkish. */
  transcribe: (audio: Float32Array) => Promise<string>
  /** Stops the worker at once (a download cancelled): the next use starts afresh. */
  dispose: () => void
}

export interface WorkerLike {
  postMessage: (message: ToWorker, transfer?: Transferable[]) => void
  addEventListener: (type: "message", listener: (event: MessageEvent<FromWorker>) => void) => void
  terminate: () => void
}

const makeWorker = (): WorkerLike =>
  new Worker(new URL("./whisper.worker.ts", import.meta.url), {
    type: "module",
    name: "whisper",
  }) as WorkerLike

export function createWhisperClient(make: () => WorkerLike = makeWorker): WhisperClient {
  let worker: WorkerLike | null = null
  let loading: Promise<void> | null = null
  let next = 0
  const listeners = new Set<(message: FromWorker) => void>()

  const current = (): WorkerLike => {
    if (worker === null) {
      const made = make()
      made.addEventListener("message", (event) => {
        for (const listener of listeners) {
          listener(event.data)
        }
      })
      worker = made
    }
    return worker
  }

  const load = (onProgress?: (percent: number) => void): Promise<void> => {
    const hear = (message: FromWorker) => {
      if (message.type === "progress") {
        onProgress?.(message.percent)
      }
    }
    listeners.add(hear)
    loading ??= new Promise<void>((resolve, reject) => {
      const done = (message: FromWorker) => {
        if (message.type === "ready") {
          listeners.delete(done)
          resolve()
        } else if (message.type === "error" && message.stage === "load") {
          listeners.delete(done)
          loading = null
          reject(new WhisperLoadError("load"))
        }
      }
      listeners.add(done)
      current().postMessage({ type: "load" })
    })
    return loading.finally(() => {
      listeners.delete(hear)
    })
  }

  const transcribe = async (audio: Float32Array): Promise<string> => {
    await load()
    const id = (next += 1)
    return new Promise<string>((resolve, reject) => {
      const hear = (message: FromWorker) => {
        if (message.type === "text" && message.id === id) {
          listeners.delete(hear)
          resolve(message.text)
        } else if (message.type === "error" && message.id === id) {
          listeners.delete(hear)
          reject(new Error("transcribe"))
        }
      }
      listeners.add(hear)
      // The samples move to the worker, not copied
      current().postMessage({ type: "transcribe", id, audio }, [audio.buffer])
    })
  }

  const dispose = () => {
    worker?.terminate()
    worker = null
    loading = null
    listeners.clear()
  }

  return { load, transcribe, dispose }
}

let shared: WhisperClient | null = null

/** The panel's one client, made on the first use. */
export function whisperClient(): WhisperClient {
  shared ??= createWhisperClient()
  return shared
}
