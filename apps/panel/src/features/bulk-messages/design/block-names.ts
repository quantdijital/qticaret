import type { TFunction } from "i18next"
import {
  Code,
  Heading,
  Image,
  Minus,
  MousePointerClick,
  MoveVertical,
  PanelTop,
  Share2,
  ShoppingBag,
  TicketPercent,
  Type,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { docText } from "@/features/content/doc-text"
import type { AddableKind, DesignBlock } from "./model"

const D = "bulkMessages.design"

/** Each block kind's mark in the palette. */
export const KIND_ICONS: Readonly<Record<AddableKind, LucideIcon>> = {
  header: PanelTop,
  heading: Heading,
  text: Type,
  image: Image,
  button: MousePointerClick,
  products: ShoppingBag,
  coupon: TicketPercent,
  divider: Minus,
  spacer: MoveVertical,
  social: Share2,
  html: Code,
}

/** A block's name: its kind's, or an order e-mail's part's own. */
export const blockName = (t: TFunction, block: DesignBlock): string =>
  block.kind === "system"
    ? t(`${D}.system.${block.part}`, { defaultValue: t(`${D}.kinds.system`) })
    : t(`${D}.kinds.${block.kind}`)

/** A block's own words, so two of a kind tell apart where the e-mail cannot be drawn. */
export function summaryOf(block: DesignBlock): string {
  switch (block.kind) {
    case "heading":
      return block.text
    case "text":
      return docText(block.doc)
    case "button":
      return block.label
    case "image":
      return block.alt
    case "coupon":
      return block.title ?? ""
    case "html":
      return block.code
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80)
    case "products":
    case "header":
    case "divider":
    case "spacer":
    case "social":
    case "footer":
    case "system":
      return ""
  }
}
