import { useCallback, useEffect, useRef, useState } from "react"
import type { DragEvent, KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { blockName } from "./block-names"
import { CanvasBlock } from "./canvas-block"
import { CanvasFrame } from "./canvas-frame"
import { placeBoxes } from "./canvas-layout"
import type { CanvasDrag, FrameLayout } from "./canvas-layout"
import { DESIGN_LIMITS, duplicateBlock, isFixed, isLocked, moveBlock } from "./model"
import type { AddableKind, EmailDesign } from "./model"

const D = "bulkMessages.design.canvas"

/** The box's width, measured as it is laid out and when it changes. */
function useWidth() {
  const [width, setWidth] = useState(0)
  const ref = useCallback((node: HTMLDivElement | null) => {
    if (!node) {
      return undefined
    }
    const measure = () => {
      setWidth(node.clientWidth)
    }
    measure()
    if (typeof ResizeObserver === "undefined") {
      return undefined
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [])
  return [width, ref] as const
}

/** The last place a block may land: above the footer. */
const lastPlace = (design: EmailDesign) =>
  design.blocks.length - (design.blocks.at(-1)?.kind === "footer" ? 1 : 0)

/**
 * The e-mail itself as the editor (docs/27 M3, like Shopify Email and
 * Klaviyo): drawn by the server as it is sent, each block a layer above
 * its place that selects it, drags it and moves it. Without a drawing
 * yet (loading, an error) the blocks stand as plain cards: the editor
 * never waits for the preview. Arrows walk the blocks, Alt with them
 * moves one, Delete removes it, Escape lets go.
 */
export function EmailCanvas({
  design,
  html,
  width,
  selected,
  focus,
  drag,
  onSelect,
  onChange,
  onRemove,
  onAdd,
  onDrag,
}: {
  design: EmailDesign
  /** The server's drawing with its block marks; none: the plain cards. */
  html: string | null
  width: number
  selected: string | null
  /** A block to take the keyboard's focus (just added, or put back): shortcuts apply to it. */
  focus: { id: string } | null
  drag: CanvasDrag
  onSelect: (id: string | null) => void
  onChange: (next: EmailDesign) => void
  onRemove: (index: number) => void
  onAdd: (kind: AddableKind, at: number) => void
  onDrag: (drag: CanvasDrag) => void
}) {
  const { t } = useTranslation()
  const [room, measured] = useWidth()
  const box = useRef<HTMLDivElement | null>(null)
  const [layout, setLayout] = useState<FrameLayout | null>(null)
  const [line, setLine] = useState<{ at: number; y: number } | null>(null)
  const [said, setSaid] = useState("")
  const focusNext = useRef<string | null>(null)
  const scale = room > 0 ? Math.min(1, room / width) : 1
  // A drawing without marks (none yet, or an older server) leaves the plain cards
  const drawn = html !== null && layout !== null && layout.boxes.size > 0
  const full = design.blocks.length >= DESIGN_LIMITS.blocks
  const movable = design.blocks.filter((block) => !isFixed(block)).length
  useEffect(() => {
    if (focus) {
      box.current
        ?.querySelector<HTMLElement>(`[data-block-id="${focus.id}"] [data-canvas-hit]`)
        ?.focus()
    }
  }, [focus])
  // A block moved or removed with the keyboard keeps the focus on the canvas
  useEffect(() => {
    const id = focusNext.current
    if (id) {
      focusNext.current = null
      box.current?.querySelector<HTMLElement>(`[data-block-id="${id}"] [data-canvas-hit]`)?.focus()
    }
  })
  const boxes = drawn ? placeBoxes(design, layout, scale) : []
  const move = (index: number, to: number) => {
    const block = design.blocks[index]
    if (block) {
      onChange(moveBlock(design, index, to))
      setSaid(
        t(`${D}.moved`, { name: blockName(t, block), position: Math.min(to, movable - 1) + 1 })
      )
    }
  }
  const placeAt = (event: DragEvent<HTMLElement>) => {
    const frame = box.current?.getBoundingClientRect()
    const rows = Array.from(box.current?.querySelectorAll("[data-block-id]") ?? []).map((row) =>
      row.getBoundingClientRect()
    )
    if (!frame) {
      return null
    }
    const before = rows.filter((row) => row.top + row.height / 2 < event.clientY).length
    const at = Math.min(before, lastPlace(design))
    const edge = rows[at]?.top ?? rows.at(-1)?.bottom ?? frame.top
    return { at, y: edge - frame.top }
  }
  const dragOver = (event: DragEvent<HTMLDivElement>) => {
    if (drag) {
      event.preventDefault()
      event.dataTransfer.dropEffect = "block" in drag ? "move" : "copy"
      setLine(placeAt(event))
    }
  }
  const drop = (event: DragEvent<HTMLDivElement>) => {
    const place = placeAt(event)
    if (drag && place) {
      event.preventDefault()
      if ("block" in drag) {
        const from = design.blocks.findIndex((block) => block.id === drag.block)
        if (from >= 0) {
          move(from, place.at > from ? place.at - 1 : place.at)
        }
      } else {
        onAdd(drag.kind, place.at)
      }
    }
    setLine(null)
    onDrag(null)
  }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const id = target.closest<HTMLElement>("[data-block-id]")?.dataset["blockId"]
    const index = design.blocks.findIndex((block) => block.id === id)
    const block = design.blocks[index]
    if (!block || !target.hasAttribute("data-canvas-hit")) {
      return
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (step !== 0 && event.altKey) {
      event.preventDefault()
      if (!isFixed(block)) {
        focusNext.current = block.id
        onSelect(block.id)
        move(index, index + step)
      }
    } else if (step !== 0) {
      event.preventDefault()
      const next = design.blocks[index + step]
      if (next) {
        focusNext.current = next.id
        onSelect(next.id)
      }
    } else if ((event.key === "Delete" || event.key === "Backspace") && !isLocked(block)) {
      event.preventDefault()
      const near = design.blocks[index + 1] ?? design.blocks[index - 1]
      focusNext.current = near?.id ?? null
      onRemove(index)
    } else if (event.key === "Escape" && selected) {
      event.preventDefault()
      event.stopPropagation()
      onSelect(null)
    }
  }
  return (
    <div ref={measured} className="w-full">
      <div
        ref={box}
        role="group"
        aria-label={t(`${D}.label`)}
        aria-describedby="email-canvas-keys"
        className={cn("relative mx-auto", drawn ? "" : "flex flex-col gap-1.5")}
        style={
          drawn ? { width: width * scale, height: layout.height * scale } : { maxWidth: width }
        }
        onKeyDown={keys}
        onDragOver={dragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setLine(null)
          }
        }}
        onDrop={drop}
      >
        {html !== null ? (
          <CanvasFrame
            html={html}
            width={width}
            scale={scale}
            height={layout?.height ?? 0}
            title={t(`${D}.frame`)}
            onLayout={setLayout}
            hidden={!drawn}
          />
        ) : null}
        {design.blocks.map((block, index) => {
          const place = boxes[index] ?? null
          return (
            <CanvasBlock
              key={block.id}
              block={block}
              box={place ? { top: place.top, height: place.height } : null}
              empty={place?.empty ?? false}
              selected={selected === block.id}
              anySelected={selected !== null}
              dragging={drag !== null && "block" in drag && drag.block === block.id}
              moves={{ up: index > 0, down: index < movable - 1, copy: !full }}
              onSelect={() => {
                onSelect(block.id)
              }}
              onMove={(by) => {
                move(index, index + by)
              }}
              onCopy={() => {
                onChange(duplicateBlock(design, index))
              }}
              onRemove={() => {
                onRemove(index)
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move"
                event.dataTransfer.setData("text/plain", block.id)
                onSelect(block.id)
                onDrag({ block: block.id })
              }}
              onDragEnd={() => {
                setLine(null)
                onDrag(null)
              }}
            />
          )
        })}
        {line ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 z-10 h-1 -translate-y-1/2 rounded-full bg-primary"
            style={{ top: line.y }}
          />
        ) : null}
      </div>
      <p id="email-canvas-keys" className="sr-only">
        {t(`${D}.keys`)}
      </p>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  )
}
