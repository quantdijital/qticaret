import { useEffect, useRef } from "react"

/** Bars of the level meter. */
export const LEVEL_BARS = 5

/**
 * How loud the microphone is, while `on`: each bar of the element the ref
 * is on gets a height from the voice's level (`--bar-0` … as 0–1), set
 * straight on the element, so a frame never renders React. The
 * microphone is opened here only once listening started on a tap; where
 * it cannot be (refused, no API), the bars stay low and nothing breaks.
 */
export function useMicLevel(on: boolean) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const media = typeof navigator === "undefined" ? undefined : navigator.mediaDevices
    const Context =
      typeof window === "undefined"
        ? undefined
        : ((window as { AudioContext?: typeof AudioContext }).AudioContext ??
          (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    if (!on || media?.getUserMedia === undefined || Context === undefined) {
      return undefined
    }
    let stopped = false
    let frame = 0
    let stream: MediaStream | null = null
    let context: AudioContext | null = null
    void media
      .getUserMedia({ audio: true })
      .then((opened) => {
        if (stopped) {
          opened.getTracks().forEach((track) => {
            track.stop()
          })
          return
        }
        stream = opened
        context = new Context()
        const analyser = context.createAnalyser()
        analyser.fftSize = 64
        context.createMediaStreamSource(opened).connect(analyser)
        const data = new Uint8Array(analyser.frequencyBinCount)
        const draw = () => {
          analyser.getByteFrequencyData(data)
          const band = Math.max(1, Math.floor(data.length / LEVEL_BARS))
          for (let bar = 0; bar < LEVEL_BARS; bar += 1) {
            let sum = 0
            for (let index = bar * band; index < (bar + 1) * band; index += 1) {
              sum += data[index] ?? 0
            }
            ref.current?.style.setProperty(`--bar-${String(bar)}`, (sum / band / 255).toFixed(2))
          }
          frame = window.requestAnimationFrame(draw)
        }
        draw()
      })
      .catch(() => undefined)
    return () => {
      stopped = true
      window.cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => {
        track.stop()
      })
      void context?.close().catch(() => undefined)
    }
  }, [on])
  return ref
}
