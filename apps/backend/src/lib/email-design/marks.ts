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

const EMPTY_STRIP =
  '<mj-section background-color="#ffffff" padding="0 24px"><mj-column><mj-spacer height="48px" /></mj-column></mj-section>'

/** A block's MJML with its id on every section; an empty block its strip. */
export function markMjml(mjml: string, id: string): string {
  const empty = mjml === ""
  const classes = empty ? `${markClass(id)} ${EMPTY_MARK}` : markClass(id)
  return (empty ? EMPTY_STRIP : mjml).replaceAll(
    "<mj-section ",
    `<mj-section css-class="${classes}" `
  )
}
