import { ADDABLE } from "@/features/bulk-messages/design/model"
import type { AddableKind, EmailDesign } from "@/features/bulk-messages/design/model"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"
import type { CustomerMessage } from "./api/customer-messages"

/**
 * An order e-mail laid out in blocks (docs/27 M3, işlem gövdeleri): the
 * campaign's editor with the message's own parts as system blocks. The
 * backend checks everything again (`lib/email-design/transactional.ts`).
 */

/**
 * What "Blok ekle" offers in an order e-mail: no product grid or coupon,
 * which would make it an advertisement (consent, İYS); no HTML block
 * (marketing e-mails only).
 */
export const TRANSACTIONAL_ADDABLE: readonly AddableKind[] = ADDABLE.filter(
  (kind) => kind !== "products" && kind !== "coupon" && kind !== "html"
)

/** A system block's id in the starter layout: the backend's `systemBlockId`. */
export const systemBlockId = (part: string): string => `s${part.replace(/_/g, "")}`.slice(0, 16)

/** The layout a shop starts from: today's e-mail, its parts in their order, under the logo. */
export const starterLayout = (parts: readonly string[]): EmailDesign => ({
  type: "email",
  version: 1,
  blocks: [
    { kind: "header", id: "header", align: "center" },
    ...parts.map((part) => ({ kind: "system" as const, id: systemBlockId(part), part })),
    { kind: "footer", id: "footer" },
  ],
})

/** The message's own `{belirteç}`s for the texts' token menu, each with what the preview says. */
export const layoutTokens = (message: CustomerMessage): ExtraToken[] =>
  message.tokens.map((token) => ({
    name: token.name,
    label: `{${token.name}}`,
    hint: token.sample,
  }))

/** The shop's name as the preview's sender: what its `{mağaza_adı}` says. */
export const senderOf = (message: CustomerMessage): string =>
  message.tokens.find((token) => token.name === "mağaza_adı")?.sample ?? ""
