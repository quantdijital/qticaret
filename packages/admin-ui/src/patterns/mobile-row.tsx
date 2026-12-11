import { Check } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "../lib/utils"
import {
  LONG_PRESS_MS,
  SLOP_PX,
  SWIPE_ACTION_PX,
  lockAxis,
  settleOffset,
  swipeOffset,
} from "../lib/row-gesture"
import type { Axis } from "../lib/row-gesture"

/**
 * An action behind a phone row, shown by dragging the row left (spec §5):
 * only one that is safe or undone easily; the record's own page has it
 * too, since a swipe is never seen.
 */
export interface SwipeAction {
  key: string
  label: string
  icon?: LucideIcon
  /** "ink" for the main one, "muted" beside it. */
  tone: "ink" | "muted"
  onRun: () => void
}

// One row open at a time: opening another shuts the last
let shutOpen: (() => void) | null = null

interface MobileRowProps {
  children: ReactNode
  onOpen?: (() => void) | undefined
  /** Picking: whether this row is picked, and a long press or a tap while picking toggles it. */
  picking?: boolean | undefined
  picked?: boolean | undefined
  onPick?: (() => void) | undefined
  /** A long press: picking starts with this row. */
  onLongPress?: (() => void) | undefined
  actions?: SwipeAction[] | undefined
}

/**
 * A phone list's row: a tap opens the record; held for half a second it
 * starts picking; dragged left it shows its actions. An up-or-down drag
 * is always the page's scroll (`touch-action: pan-y`, the browser takes
 * it and the row lets go). With reduced motion it moves without sliding.
 */
export function MobileRow({
  children,
  onOpen,
  picking,
  picked,
  onPick,
  onLongPress,
  actions,
}: MobileRowProps) {
  const swipe = !picking && actions && actions.length > 0 ? actions : null
  const width = swipe ? swipe.length * SWIPE_ACTION_PX : 0
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; y: number; from: number; axis: Axis | null } | null>(null)
  const timer = useRef<number | null>(null)
  // A press that became a long press or a drag is not also a tap
  const swallow = useRef(false)

  const stopTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }
  useEffect(() => stopTimer, [])
  const shut = useCallback(() => {
    setOffset(0)
  }, [])
  const open = offset !== 0
  useEffect(() => {
    if (!open) {
      return undefined
    }
    shutOpen?.()
    shutOpen = shut
    return () => {
      if (shutOpen === shut) {
        shutOpen = null
      }
    }
  }, [open, shut])

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return
    }
    swallow.current = false
    drag.current = { x: event.clientX, y: event.clientY, from: offset, axis: null }
    if (onLongPress && !picking && offset === 0) {
      timer.current = window.setTimeout(() => {
        timer.current = null
        swallow.current = true
        drag.current = null
        onLongPress()
      }, LONG_PRESS_MS)
    }
  }
  const onPointerMove = (event: ReactPointerEvent) => {
    const start = drag.current
    if (!start) {
      return
    }
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= SLOP_PX) {
      stopTimer()
    }
    if (start.axis === null) {
      start.axis = lockAxis(dx, dy)
      if (start.axis === "x" && swipe) {
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }
    }
    if (start.axis === "x" && swipe) {
      swallow.current = true
      setOffset(swipeOffset(start.from, dx, width))
    }
  }
  const onPointerEnd = () => {
    stopTimer()
    const start = drag.current
    drag.current = null
    if (start?.axis === "x" && swipe) {
      setDragging(false)
      setOffset((now) => settleOffset(now, width))
    } else if (start?.axis === "y") {
      // The page scrolled: never a tap
      swallow.current = true
    }
  }

  return (
    <li
      data-slot="mobile-row"
      data-picked={picked ? "true" : undefined}
      aria-selected={picking ? Boolean(picked) : undefined}
      className="relative overflow-hidden"
    >
      {swipe ? (
        <div
          aria-hidden={offset === 0 ? true : undefined}
          className="absolute inset-y-0 right-0 flex"
          style={{ width }}
        >
          {swipe.map((action) => (
            <button
              key={action.key}
              type="button"
              tabIndex={offset === 0 ? -1 : undefined}
              className={cn(
                "flex h-full flex-col items-center justify-center gap-1 px-1 text-xs font-medium",
                action.tone === "ink"
                  ? "bg-foreground text-background"
                  : "bg-muted-foreground text-background"
              )}
              style={{ width: SWIPE_ACTION_PX }}
              onClick={() => {
                shut()
                action.onRun()
              }}
            >
              {action.icon ? <action.icon className="size-5" aria-hidden="true" /> : null}
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onContextMenu={
          onLongPress
            ? (event) => {
                // A held finger picks; the browser's own menu would cover it
                event.preventDefault()
              }
            : undefined
        }
        // Before the row's own links: after a hold or a drag, on an open row and while
        // picking, a tap is the row's, never the link's
        onClickCapture={(event) => {
          const held = swallow.current
          swallow.current = false
          if (!held && offset === 0 && !picking) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          if (held) {
            return
          }
          if (offset !== 0) {
            shut()
          } else {
            onPick?.()
          }
        }}
        onClick={onOpen}
        style={offset !== 0 ? { transform: `translateX(${String(offset)}px)` } : undefined}
        className={cn(
          "relative flex min-h-15 touch-pan-y items-center gap-3 bg-card px-4 py-2.5 select-none [-webkit-touch-callout:none]",
          !dragging && "transition-transform duration-200 ease-out motion-reduce:transition-none",
          (Boolean(onOpen) || picking) && "cursor-pointer active:bg-muted",
          picked && "bg-accent"
        )}
      >
        {picking ? (
          <span
            aria-hidden="true"
            className={cn(
              "grid size-5.5 shrink-0 place-items-center rounded-full border",
              picked ? "border-foreground bg-foreground text-background" : "border-border"
            )}
          >
            {picked ? <Check className="size-3.5" strokeWidth={3} /> : null}
          </span>
        ) : null}
        {children}
      </div>
    </li>
  )
}
