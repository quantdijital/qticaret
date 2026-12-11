import { z } from "zod"
import { EXTENSION_CATEGORIES } from "./registry"

/**
 * The page's address: `/extensions?category=shipping&q=kargo&item=ptt`
 * (a category, a search, an entry's detail open), so a link can point at
 * one entry ("PTT Kargo" from the menu's count, the command menu).
 */
export const extensionsSearchSchema = z.object({
  category: z.enum(EXTENSION_CATEGORIES).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  item: z.string().max(64).optional().catch(undefined),
})

export type ExtensionsSearch = z.infer<typeof extensionsSearchSchema>
