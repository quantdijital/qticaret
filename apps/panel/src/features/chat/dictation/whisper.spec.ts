import { afterEach, describe, expect, it, vi } from "vitest"
import { createWhisperClient, WhisperLoadError } from "./whisper-client"
import type { WorkerLike } from "./whisper-client"
import type { FromWorker, ToWorker } from "./whisper-protocol"

/** The worker, played by the test: it records what it was told and answers as told. */
class FakeWorker implements WorkerLike {
  told: ToWorker[] = []
  terminated = false
  private listener: ((event: MessageEvent<FromWorker>) => void) | null = null
  private failures: (() => void)[] = []
  postMessage(message: ToWorker) {
    this.told.push(message)
  }
  addEventListener(
    type: "message" | "error" | "messageerror",
    listener: ((event: MessageEvent<FromWorker>) => void) | (() => void)
  ) {
    if (type === "message") {
      this.listener = listener as (event: MessageEvent<FromWorker>) => void
    } else {
      this.failures.push(listener as () => void)
    }
  }
  /** The worker's script broke (an `error` event). */
  crash() {
    for (const failure of this.failures) {
      failure()
    }
  }
  terminate() {
    this.terminated = true
  }
  say(message: FromWorker) {
    this.listener?.({ data: message } as MessageEvent<FromWorker>)
  }
}

describe("the speech model's client", () => {
  it("loads once, hears the download's percent, then writes down", async () => {
    const worker = new FakeWorker()
    const client = createWhisperClient(() => worker)
    const percents: number[] = []
    const loading = client.load((percent) => percents.push(percent))
    worker.say({ type: "progress", percent: 40 })
    worker.say({ type: "ready" })
    await loading
    expect(percents).toEqual([40])
    // A second load is the same one: nothing more is asked of the worker
    await client.load()
    expect(worker.told).toEqual([{ type: "load" }])

    const words = client.transcribe(new Float32Array(16_000))
    await vi.waitFor(() => {
      expect(worker.told).toHaveLength(2)
    })
    const asked = worker.told[1]
    expect(asked?.type).toBe("transcribe")
    const id = asked?.type === "transcribe" ? asked.id : -1
    // Another request's answer is not this one's
    worker.say({ type: "text", id: id + 1, text: "başka" })
    worker.say({ type: "text", id, text: "bugünkü siparişler" })
    await expect(words).resolves.toBe("bugünkü siparişler")
  })

  it("says a failed download, and tries afresh on the next load", async () => {
    const worker = new FakeWorker()
    const client = createWhisperClient(() => worker)
    const first = client.load()
    worker.say({ type: "error", stage: "load" })
    await expect(first).rejects.toBeInstanceOf(WhisperLoadError)
    const second = client.load()
    expect(worker.told).toEqual([{ type: "load" }, { type: "load" }])
    worker.say({ type: "ready" })
    await expect(second).resolves.toBeUndefined()
  })

  it("stops the worker when a download is cancelled: what waited fails, the next use makes a new one", async () => {
    const workers: FakeWorker[] = []
    const client = createWhisperClient(() => {
      const made = new FakeWorker()
      workers.push(made)
      return made
    })
    const waiting = client.load()
    client.dispose()
    expect(workers[0]?.terminated).toBe(true)
    await expect(waiting).rejects.toBeInstanceOf(WhisperLoadError)
    void client.load()
    expect(workers).toHaveLength(2)
  })

  it("fails a transcription that waits when the client is stopped", async () => {
    const worker = new FakeWorker()
    const client = createWhisperClient(() => worker)
    const loading = client.load()
    worker.say({ type: "ready" })
    await loading
    const words = client.transcribe(new Float32Array(16))
    await vi.waitFor(() => {
      expect(worker.told).toHaveLength(2)
    })
    client.dispose()
    await expect(words).rejects.toThrow("transcribe")
  })

  it("fails what waits when the worker breaks, and starts a new one next time", async () => {
    const workers: FakeWorker[] = []
    const client = createWhisperClient(() => {
      const made = new FakeWorker()
      workers.push(made)
      return made
    })
    const loading = client.load()
    workers[0]?.crash()
    await expect(loading).rejects.toBeInstanceOf(WhisperLoadError)
    expect(workers[0]?.terminated).toBe(true)
    void client.load()
    expect(workers).toHaveLength(2)
  })
})

const library = vi.hoisted(() => ({
  pipeline: vi.fn(),
  env: {
    allowLocalModels: true,
    useWasmCache: true,
    backends: { onnx: { wasm: { wasmPaths: "https://cdn.jsdelivr.net/npm/" } } },
  },
}))
vi.mock("@huggingface/transformers", () => library)

describe("the speech model's worker", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it("loads Whisper small on WebAssembly and writes Turkish down", async () => {
    const posted: FromWorker[] = []
    vi.spyOn(window, "postMessage").mockImplementation((message: unknown) => {
      posted.push(message as FromWorker)
    })
    const transcriber = vi.fn().mockResolvedValue({ text: "  stoku  azalan ürünler " })
    library.pipeline.mockImplementation(
      (_task: string, _model: string, options: { progress_callback: (info: unknown) => void }) => {
        options.progress_callback({ status: "progress_total", loaded: 50, total: 200 })
        return Promise.resolve(transcriber)
      }
    )
    await import("./whisper.worker")
    const tell = (data: ToWorker) => {
      window.dispatchEvent(new MessageEvent("message", { data }))
    }

    // Built with the mirror: the files come from our host, by commit
    vi.stubEnv("VITE_ASR_MODEL_BASE", "https://files.example.com/models")
    tell({ type: "load" })
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: "ready" })
    })
    expect(posted).toContainEqual({ type: "progress", percent: 25 })
    expect(library.env).toMatchObject({ allowLocalModels: false, useWasmCache: false })
    expect(library.env).toMatchObject({
      remoteHost: "https://files.example.com/models/",
      remotePathTemplate: "{model}/{revision}/",
    })
    // The runtime from our own assets, not jsDelivr
    expect(library.env.backends.onnx.wasm.wasmPaths).toBeUndefined()
    expect(library.pipeline).toHaveBeenCalledWith(
      "automatic-speech-recognition",
      "onnx-community/whisper-small",
      expect.objectContaining({
        revision: "36050c46d777d46dc4b5f43f6d90574fc38f8732",
        device: "wasm",
        dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
      })
    )

    const audio = new Float32Array(8)
    tell({ type: "transcribe", id: 7, audio })
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: "text", id: 7, text: "stoku azalan ürünler" })
    })
    expect(transcriber).toHaveBeenCalledWith(audio, {
      language: "turkish",
      task: "transcribe",
      chunk_length_s: 30,
    })

    transcriber.mockRejectedValueOnce(new Error("bad audio"))
    tell({ type: "transcribe", id: 8, audio })
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: "error", stage: "transcribe", id: 8 })
    })
  })
})
