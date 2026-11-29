import { model } from "@medusajs/framework/utils"
import { TRANSLATION_STATUSES } from "../../../lib/translations/status"
import { StorefrontMenu } from "./storefront-menu"

/**
 * A menu's words in a language other than the default (adr/0089 Ek C5,
 * menus): the menu and its links are one, in the default language; this
 * row holds only another language's title and its links' labels and
 * addresses, each link by what it opens (`lib/storefront/menu-texts.ts`),
 * since the menu screen writes a menu's links anew on every save. One row
 * per menu and language; it goes with its menu.
 */
export const StorefrontMenuText = model
  .define("storefront_menu_text", {
    id: model.id({ prefix: "smtext" }).primaryKey(),
    menu: model.belongsTo(() => StorefrontMenu, { mappedBy: "texts" }),
    /** A storefront language that is not the default one (`translationLocaleOf`). */
    locale: model.text(),
    /** The menu's title in this language (a footer column's heading). */
    title: model.text().nullable(),
    /** The links' words by link key (`MenuLinkTexts`). */
    links: model.json(),
    /** Only an approved row is shown (adr/0089 §4, docs/24 K14). */
    translation_status: model.enum([...TRANSLATION_STATUSES]).default("approved"),
    /** The staff member who last saved it. */
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["menu_id", "locale"], unique: true, where: "deleted_at IS NULL" }])
