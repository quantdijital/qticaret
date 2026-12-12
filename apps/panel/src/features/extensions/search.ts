import { z } from "zod"
import { EXTENSION_CATEGORIES } from "./registry"

/**
 * The list's address: `/extensions?category=shipping&q=kargo` (a
 * category, a search). `item` was the side panel's entry before each had
 * a page of its own: an old link with it opens that page.
 */
export const extensionsSearchSchema = z.object({
  category: z.enum(EXTENSION_CATEGORIES).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  item: z.string().max(64).optional().catch(undefined),
})

export type ExtensionsSearch = z.infer<typeof extensionsSearchSchema>

/**
 * An entry's page: its tab (`?part=setup`), and the word Google's consent
 * screen sends back (`?google=connected`), read once on Google's Kurulum.
 */
export const extensionPageSearch = (
  search: Record<string, unknown>
): { part?: string; google?: string } => ({
  ...(typeof search["part"] === "string" ? { part: search["part"] } : {}),
  ...(typeof search["google"] === "string" ? { google: search["google"] } : {}),
})
