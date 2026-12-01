import { useEffect, useRef, useState } from "react"
import type { SyntheticEvent } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { frameDocument } from "@/features/bulk-messages/editor/frame-document"
import { measureFrame } from "./canvas-layout"
import type { FrameLayout } from "./canvas-layout"

type Slot = "a" | "b"

interface Frames {
  a: string | null
  b: string | null
  active: Slot
}

const otherOf = (slot: Slot): Slot => (slot === "a" ? "b" : "a")

/**
 * The e-mail as the server drew it, at its own width, scaled down to the
 * canvas. It runs no script (`sandbox` without `allow-scripts`); it keeps
 * the panel's origin only so the panel can read where each block landed
 * (`allow-same-origin`). It takes no pointer: the canvas's layer above it
 * is what is clicked, so no link in it ever opens. A new drawing loads in
 * a second, hidden frame and takes the first's place once it is laid out:
 * the e-mail never blinks while it is being written.
 */
export function CanvasFrame({
  html,
  width,
  scale,
  height,
  title,
  onLayout,
  hidden = false,
}: {
  html: string
  width: number
  scale: number
  height: number
  title: string
  onLayout: (layout: FrameLayout) => void
  /** Measured but not shown: the canvas stands as plain cards. */
  hidden?: boolean
}) {
  const shown = useRef<HTMLIFrameElement | null>(null)
  const [frames, setFrames] = useState<Frames>({ a: html, b: null, active: "a" })
  // The newest drawing goes to the hidden frame (state set as it is rendered, not in an effect)
  const spare = otherOf(frames.active)
  if (frames[frames.active] !== html && frames[spare] !== html) {
    setFrames({ ...frames, [spare]: html })
  }
  // A new width lays the e-mail out again
  useEffect(() => {
    const doc = shown.current?.contentDocument
    if (doc?.documentElement) {
      onLayout(measureFrame(doc))
    }
  }, [width, frames.active, onLayout])
  const loaded = (slot: Slot, event: SyntheticEvent<HTMLIFrameElement>) => {
    const frame = event.currentTarget
    const doc = frame.contentDocument
    if (!doc?.documentElement) {
      return
    }
    // A picture loading late moves what is under it: measured again then, while shown
    doc.addEventListener(
      "load",
      () => {
        if (frame.dataset["active"] !== undefined) {
          onLayout(measureFrame(doc))
        }
      },
      true
    )
    if (frames[slot] === html) {
      onLayout(measureFrame(doc))
      if (frames.active !== slot) {
        setFrames({ ...frames, active: slot })
      }
    }
  }
  return (["a", "b"] as const).map((slot) => {
    const doc = frames[slot]
    const active = slot === frames.active
    return doc === null ? null : (
      <iframe
        key={slot}
        ref={active ? shown : undefined}
        title={title}
        // allow-scripts is never added (allow-same-origin + merchant HTML)
        sandbox="allow-same-origin"
        srcDoc={frameDocument(doc)}
        tabIndex={-1}
        aria-hidden="true"
        data-active={active ? "" : undefined}
        onLoad={(event) => {
          loaded(slot, event)
        }}
        className={cn(
          "pointer-events-none absolute top-0 left-0 block origin-top-left border-0",
          (!active || hidden) && "invisible"
        )}
        style={{ width, height: Math.max(height, 1), transform: `scale(${String(scale)})` }}
      />
    )
  })
}
