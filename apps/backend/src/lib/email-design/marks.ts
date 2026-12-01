import { AsyncLocalStorage } from "node:async_hooks"

/**
 * The block editor's canvas (docs/27 M3) draws the live preview and lets
 * the shop click a block in it: while `withBlockMarks` runs, every block's
 * sections carry its id as a class (`qtb-<id>`), and a block that would
 * draw nothing (an empty text, a product list whose products are gone)
 * draws an empty marked strip (`qte`) so it still has a place to click.
 * Only the preview routes turn it on: a send never carries the marks.
 */

const marking = new AsyncLocalStorage<true>()

export function withBlockMarks<T>(render: () => T): T {
  return marking.run(true, render)
}

export const marksOn = (): boolean => marking.getStore() === true

/** A block id as a class name: the schema keeps ids `[a-z0-9]`, checked again here. */
export const markClass = (id: string): string => `qtb-${id.replace(/[^a-z0-9]/g, "")}`

/** The class the empty strip adds. */
export const EMPTY_MARK = "qte"

/**
 * The attribute `mjml.ts` writes into each `<mj-section>` it opens for a
 * block (empty when the block has no mark). It is given where the section is
 * generated, never patched into the finished MJML: an HTML block's code may
 * hold the text `<mj-section ` and must pass through untouched.
 */
export const markAttr = (id: string | undefined, empty = false): string =>
  id ? ` css-class="${markClass(id)}${empty ? ` ${EMPTY_MARK}` : ""}"` : ""

/** The empty strip a block that draws nothing gets on the canvas. */
export const emptyStrip = (id: string): string =>
  `<mj-section${markAttr(id, true)} background-color="#ffffff" padding="0 24px"><mj-column><mj-spacer height="48px" /></mj-column></mj-section>`
