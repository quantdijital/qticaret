import type { AddableKind, EmailDesign } from "./model"

/** What is being dragged over the canvas: one of its blocks, or a kind from the palette. */
export type CanvasDrag = { block: string } | { kind: AddableKind } | null

/** The e-mail's width on each screen: MJML's 600, and a phone's. */
export const CANVAS_WIDTH = { desktop: 600, phone: 375 } as const

/** Where a block sits in the drawn e-mail, in the e-mail's own pixels. */
export interface BlockBox {
  top: number
  height: number
  /** Drawn as an empty strip: nothing of it reaches the e-mail yet. */
  empty: boolean
}

/** The drawn e-mail's height and its blocks' places, by block id. */
export interface FrameLayout {
  height: number
  boxes: ReadonlyMap<string, BlockBox>
}

const MARK = /^qtb-([a-z0-9]+)$/

/** Every marked section's place (the server's `qtb-<id>` classes), a block's sections as one box. */
export function measureFrame(doc: Document): FrameLayout {
  const boxes = new Map<string, BlockBox>()
  const bottoms = new Map<string, number>()
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>("[class*='qtb-']"))) {
    // Outlook's copy (`qtb-<id>-outlook`) never matches: only the drawn div counts
    const id = Array.from(element.classList)
      .map((name) => MARK.exec(name)?.[1])
      .find(Boolean)
    if (!id) {
      continue
    }
    const rect = element.getBoundingClientRect()
    const known = boxes.get(id)
    const top = Math.min(known?.top ?? rect.top, rect.top)
    const bottom = Math.max(bottoms.get(id) ?? rect.bottom, rect.bottom)
    bottoms.set(id, bottom)
    boxes.set(id, { top, height: bottom - top, empty: element.classList.contains("qte") })
  }
  return { height: doc.documentElement.scrollHeight, boxes }
}

/** How tall a block not in the drawing yet (just added) stands, under the one before it. */
const MISSING_HEIGHT = 32

/** Each block's layer on the canvas, scaled; one the drawing lacks waits under the one before. */
export function placeBoxes(design: EmailDesign, layout: FrameLayout, scale: number): BlockBox[] {
  const placed: BlockBox[] = []
  let bottom = 0
  for (const block of design.blocks) {
    const found = layout.boxes.get(block.id)
    const top = found ? found.top : bottom
    const height = found ? found.height : MISSING_HEIGHT
    bottom = Math.max(bottom, top + height)
    placed.push({ top: top * scale, height: height * scale, empty: found?.empty ?? true })
  }
  return placed
}
