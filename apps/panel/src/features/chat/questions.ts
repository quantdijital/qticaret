import { z } from "zod"

/**
 * The questions a link may ask the chat (dashboard "Öne çıkanlar"): a
 * closed list, each worded in `ai.chat.asks.<key>`. The address carries
 * the key, never the words, so a link cannot make the assistant ask a
 * question nobody here wrote.
 */
export const ASKABLE = [
  "sales_up",
  "sales_down",
  "orders_up",
  "orders_down",
  "basket_up",
  "basket_down",
  "product_surge",
  "product_drop",
  "stock_cover",
  "idle_stock",
  "returns_up",
  "search_zero",
  "payment_shift",
  "source_shift",
  "buyers_shift",
] as const
export type Askable = (typeof ASKABLE)[number]

const KNOWN = new Set<string>(ASKABLE)

export const isAskable = (key: string): key is Askable => KNOWN.has(key)

/** The chat's address: `/chat?q=sales_down` asks that question once on a new chat. */
export const chatSearchSchema = z.object({
  q: z.string().trim().max(300).optional().catch(undefined),
})
export type ChatSearch = z.infer<typeof chatSearchSchema>
