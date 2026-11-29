import type { z } from "@medusajs/framework/zod"
import { menuTextsInput } from "../../../lib/storefront/menu-texts"
import { menuInput } from "../../../lib/storefront/menus"

/** A storefront menu with its links (adr/0049); the same body creates or replaces one. */
export const AdminPostStorefrontMenu = menuInput
export type AdminPostStorefrontMenuType = z.output<typeof AdminPostStorefrontMenu>

/** A menu's words in another language (adr/0089 Ek C5): its title, its links' by link key. */
export const AdminPostStorefrontMenuTexts = menuTextsInput
export type AdminPostStorefrontMenuTextsType = z.output<typeof AdminPostStorefrontMenuTexts>
