import type { TFunction } from "i18next"
import type { JSONContent } from "@tiptap/react"
import type { DesignBlock, EmailDesign } from "./model"

/**
 * The starter layouts (docs/27 M3): data only, a document the editor then
 * changes like any other. Their words come from the panel's language
 * files; pictures, products and promotions are left for the shop to pick.
 */

export const STARTERS = ["announcement", "products", "coupon", "newsletter"] as const
export type Starter = (typeof STARTERS)[number]

const T = "bulkMessages.design.starters"

const text = (...paragraphs: string[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((words) => ({
    type: "paragraph",
    content: [{ type: "text", text: words }],
  })),
})

/** The starter's blocks; ids are fixed (each document starts fresh) and the footer last. */
export function starterDesign(starter: Starter, t: TFunction): EmailDesign {
  const w = (key: string) => t(`${T}.${starter}.${key}`)
  const header: DesignBlock = { kind: "header", id: "header1", align: "center" }
  const footer: DesignBlock = { kind: "footer", id: "footer" }
  const button: DesignBlock = {
    kind: "button",
    id: "button1",
    label: w("button"),
    href: "/",
    align: "center",
  }
  const heading: DesignBlock = {
    kind: "heading",
    id: "heading1",
    text: w("heading"),
    level: 1,
    align: "left",
  }
  const middle: Record<Starter, DesignBlock[]> = {
    announcement: [heading, { kind: "text", id: "text1", doc: text(w("text")) }, button],
    products: [
      heading,
      { kind: "text", id: "text1", doc: text(w("text")) },
      { kind: "products", id: "products1", product_ids: [], columns: 2 },
      button,
    ],
    coupon: [
      heading,
      { kind: "text", id: "text1", doc: text(w("text")) },
      {
        kind: "coupon",
        id: "coupon1",
        promotion_id: null,
        title: w("couponTitle"),
        note: w("couponNote"),
      },
      button,
    ],
    newsletter: [
      heading,
      { kind: "text", id: "text1", doc: text(w("text")) },
      { kind: "divider", id: "divider1" },
      { kind: "heading", id: "heading2", text: w("section"), level: 2, align: "left" },
      { kind: "text", id: "text2", doc: text(w("sectionText")) },
      button,
      { kind: "social", id: "social1", align: "center" },
    ],
  }
  return { type: "email", version: 1, blocks: [header, ...middle[starter], footer] }
}
