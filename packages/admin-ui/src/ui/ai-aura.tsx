import * as React from "react"
import { Slot } from "radix-ui"

/** `idle` a quiet hairline, `active` turning while AI works, `done` one sweep that settles to idle. */
export type AiAuraState = "idle" | "active" | "done"

export interface AiAuraProps extends React.ComponentProps<"div"> {
  state?: AiAuraState
  /** Draws nothing of its own: the props go to the one child (a dialog's or a popover's content). */
  asChild?: boolean
  /** The box's own colour, which the ring is painted around: a dialog's, a popover's or a card's. */
  fill?: "background" | "popover" | "card"
  /** Its shadow: a dialog or a popover floats (`overlay`), a box in the page sits (`card`). */
  lift?: "overlay" | "card" | "none"
}

/** Whether the box is on the screen with the tab showing: off it, nothing turns. */
function useShowing(node: Element | null, watch: boolean): boolean {
  const [inView, setInView] = React.useState(true)
  const [visible, setVisible] = React.useState(true)
  React.useEffect(() => {
    if (!watch || node === null || typeof IntersectionObserver === "undefined") {
      return
    }
    const observer = new IntersectionObserver((entries) => {
      setInView(entries.some((entry) => entry.isIntersecting))
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [node, watch])
  React.useEffect(() => {
    if (!watch) {
      return
    }
    const sync = () => {
      setVisible(document.visibilityState !== "hidden")
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
    }
  }, [watch])
  return inView && visible
}

/**
 * The AI ring (docs/18 §4.6, `theme/ai.css`): any box where AI works wears
 * it, the box's own border painted in the AI palette. Its corners are the
 * box's; it adds no element and moves nothing. Under reduced motion it
 * stands still.
 */
export function AiAura({
  state = "idle",
  asChild = false,
  fill = "background",
  lift = "overlay",
  ref,
  ...props
}: AiAuraProps) {
  const [node, setNode] = React.useState<HTMLDivElement | null>(null)
  const showing = useShowing(node, state === "active")
  const Comp = asChild ? Slot.Root : "div"
  const setRef = React.useCallback(
    (element: HTMLDivElement | null) => {
      setNode(element)
      if (typeof ref === "function") {
        ref(element)
      } else if (ref) {
        ref.current = element
      }
    },
    [ref]
  )
  return (
    <Comp
      ref={setRef}
      data-ai-aura={state}
      data-ai-fill={fill === "background" ? undefined : fill}
      data-ai-lift={lift === "overlay" ? undefined : lift}
      data-ai-paused={showing ? undefined : ""}
      {...props}
    />
  )
}

/**
 * The ring's state from whether AI is at work: `active` while it is, `done`
 * once it has answered (`ok`), back to `idle` after a failure or a stop.
 */
export function useAiAuraState(busy: boolean, ok = true): AiAuraState {
  const [state, setState] = React.useState<AiAuraState>(busy ? "active" : "idle")
  const [was, setWas] = React.useState(busy)
  if (busy !== was) {
    setWas(busy)
    setState(busy ? "active" : ok ? "done" : "idle")
  }
  return state
}
