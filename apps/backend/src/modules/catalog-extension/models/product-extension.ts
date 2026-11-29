import { model } from "@medusajs/framework/utils"
import { languageColumns } from "../../../lib/translations/dml"
import { RESTRICTIONS } from "../../../lib/catalog/restrictions"

export const PRODUCT_CONDITIONS = ["new", "refurbished", "used", "damaged"] as const
export const PRODUCT_KINDS = ["physical", "digital", "service"] as const
/** How a dated product is booked (adr/0076 §2); `range` is reserved, not yet written (§11). */
export const PRODUCT_BOOKING_MODES = ["none", "departure", "range"] as const

/**
 * What Medusa's product has no column for (F3.1, docs/13 §2.2 and §2.4),
 * linked one to one to the product:
 * - `condition`: schema.org `itemCondition` in JSON-LD and feeds;
 * - `kind`: physical products need weight and dimensions to be published;
 *   digital and service products sell without shipping (F3.2);
 * - `primary_category_id`: breadcrumb, JSON-LD and "back to category". The
 *   link to the category can go without an event, so readers check that it
 *   is still one of the product's categories;
 * - `successor_product_id`: where the product's URL points once it is no
 *   longer sold (a 301, docs/13 §2.4);
 * - `withdrawal_excluded`: the product's own withdrawal mark (F13.6, adr/0041
 *   §3), read by its kind (adr/0052 Ek 2026-11-03, `productMarkOf`): a
 *   physical product is a sealed hygiene good, returnable while unopened
 *   (MSY md. 15/1-ç); a digital or service one is out once delivered or
 *   performed (md. 15/1-ğ, h). A faulty or wrong item still comes back;
 * - `restriction`: sold to adults only, and why (F13.4, adr/0041 §4); a
 *   category's mark reaches the product too;
 * - `is_gift_card`: its variants are gift card amounts; a paid unit issues
 *   a card to the recipient the line names (adr/0025 Ek 2026-11-03). Not
 *   Medusa's `is_giftcard`: the loyalty plugin issues weak codes for that
 *   one as the order is placed, before it is paid.
 * - `addons`: up to five add-ons a shopper picks on the product page (a
 *   typed text, one of a few choices), each with its price in lira
 *   (adr/0052). The shape is `lib/catalog/addons`' schema; null: none.
 * - `description_doc`: the long description as a content document
 *   (adr/0055, `lib/catalog/description`); `product.description` keeps its
 *   plain text. Null: the product has plain text only.
 * - `summary_doc`: the short description as the shop wrote it, a content
 *   document held to the short slot's set (adr/0055 Ek 2026-11-06,
 *   `lib/catalog/summary`), shown under the product's name above its
 *   price, and the meta description's fallback. Null: none.
 * - `booking_mode`: a dated product sold by departure (adr/0076 §2), a
 *   service under the `catalog.booking` flag; its places are the booking
 *   module's, not stock. `none` for every other product.
 * - `badge`: the product's own card badge ("Sınırlı"), one short line of
 *   clean text (`lib/catalog/badge`), shown while the shop has manual
 *   badges on (`product_badges` settings). Null: none.
 * - `max_quantity`: the most of the product (all its variants together)
 *   one order may hold (S5, `lib/catalog/purchase-limit`), checked as lines
 *   are added or changed and at checkout. Null: no limit.
 * - `shipping_class`: how the product ships (adr/0087 §1): `free` (the
 *   built-in "Ücretsiz kargo") or one of the shop's own classes' keys
 *   (`shipping.shipping_classes`, a surcharge). Null, or a class the shop
 *   no longer has: Standard.
 * - `upsell_product_ids`, `cross_sell_product_ids`: the shop's linked
 *   products (S3, `lib/catalog/linked-products`), each an ordered list of
 *   at most twelve product ids: better or similar ones shown on the
 *   product's page, and ones bought with it shown in the cart. No foreign
 *   key: a product deleted or unpublished since is skipped as they are
 *   read. Null: none.
 */
export const ProductExtension = model
  .define("product_extension", {
    id: model.id({ prefix: "pext" }).primaryKey(),
    // Languages (adr/0089): the source row is the default language's
    ...languageColumns(),
    source: model.belongsTo(() => ProductExtension, { mappedBy: "translations" }).nullable(),
    translations: model.hasMany(() => ProductExtension, { mappedBy: "source" }),
    condition: model.enum([...PRODUCT_CONDITIONS]).default("new"),
    kind: model.enum([...PRODUCT_KINDS]).default("physical"),
    primary_category_id: model.text().nullable(),
    successor_product_id: model.text().nullable(),
    withdrawal_excluded: model.boolean().default(false),
    restriction: model.enum([...RESTRICTIONS]).nullable(),
    is_gift_card: model.boolean().default(false),
    addons: model.json().nullable(),
    description_doc: model.json().nullable(),
    summary_doc: model.json().nullable(),
    booking_mode: model.enum([...PRODUCT_BOOKING_MODES]).default("none"),
    badge: model.text().nullable(),
    max_quantity: model.number().nullable(),
    shipping_class: model.text().nullable(),
    upsell_product_ids: model.array().nullable(),
    cross_sell_product_ids: model.array().nullable(),
    // A language row's add-on texts by add-on and choice id (adr/0089 Ek C4 part 2); null on a source row
    addon_texts: model.json().nullable(),
  })
  .cascades({ delete: ["translations"] })
  .indexes([{ on: ["source_id", "locale"], unique: true, where: "source_id IS NOT NULL" }])
