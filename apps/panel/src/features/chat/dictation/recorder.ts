import { WHISPER_RATE } from "./whisper-protocol"

/*
 * The microphone's sound for the speech model: recorded in the browser
 * (MediaRecorder), then turned into 16 kHz mono samples. A pause after
 * speech ends it, as a person who stopped talking means; a minute at most.
 */

/** Quiet this long after speech: done. */
export const QUIET_MS = 2500
/** The longest a recording runs. */
export const LONGEST_MS = 60_000
/** Louder than this (RMS, 0–1) counts as speech. */
const SPEECH_LEVEL = 0.02

export interface Recording {
  /** Ends it and gives its samples (empty when nothing was heard). */
  stop: () => Promise<Float32Array>
  /** Ends it and drops the sound. */
  cancel: () => void
}

/** Whether this browser can record for the model (every current desktop browser). */
export const canRecord = (): boolean =>
  typeof navigator !== "undefined" &&
  typeof navigator.mediaDevices?.getUserMedia === "function" &&
  typeof window.MediaRecorder === "function" &&
  typeof window.OfflineAudioContext === "function" &&
  typeof window.Worker === "function" &&
  typeof WebAssembly === "object"

/** The recorded file as 16 kHz mono samples (the browser resamples on decoding). */
async function samplesOf(blob: Blob): Promise<Float32Array> {
  if (blob.size === 0) {
    return new Float32Array(0)
  }
  const decoder = new OfflineAudioContext(1, 1, WHISPER_RATE)
  const audio = await decoder.decodeAudioData(await blob.arrayBuffer())
  if (audio.numberOfChannels === 1) {
    return audio.getChannelData(0)
  }
  const mixed = new Float32Array(audio.length)
  for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
    const data = audio.getChannelData(channel)
    for (let index = 0; index < data.length; index += 1) {
      mixed[index] = (mixed[index] ?? 0) + (data[index] ?? 0) / audio.numberOfChannels
    }
  }
  return mixed
}

/**
 * Starts recording (the browser asks for the microphone here, on the
 * tap). `onEnd` is called when a pause or the time limit ends it.
 */
export async function startRecording(onEnd: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  })
  const recorder = new MediaRecorder(stream)
  const parts: Blob[] = []
  recorder.addEventListener("dataavailable", (event) => {
    parts.push(event.data)
  })
  recorder.start()

  // The pause: the level read a few times a second
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  const started = Date.now()
  let spoke = false
  let lastSound = started
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const value of samples) {
      sum += value * value
    }
    const now = Date.now()
    if (Math.sqrt(sum / samples.length) > SPEECH_LEVEL) {
      spoke = true
      lastSound = now
    }
    if ((spoke && now - lastSound > QUIET_MS) || now - started > LONGEST_MS) {
      onEnd()
    }
  }, 150)

  let ended = false
  const end = () => {
    ended = true
    window.clearInterval(timer)
    void context.close().catch(() => undefined)
    for (const track of stream.getTracks()) {
      track.stop()
    }
  }

  return {
    stop: () =>
      new Promise<Float32Array>((resolve, reject) => {
        if (ended) {
          resolve(new Float32Array(0))
          return
        }
        recorder.addEventListener(
          "stop",
          () => {
            samplesOf(new Blob(parts, { type: recorder.mimeType })).then(resolve, reject)
          },
          { once: true }
        )
        recorder.stop()
        end()
      }),
    cancel: () => {
      if (!ended) {
        recorder.stop()
        end()
      }
    },
  }
}
