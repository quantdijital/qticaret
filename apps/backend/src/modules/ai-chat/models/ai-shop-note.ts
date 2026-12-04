import { model } from "@medusajs/framework/utils"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): the shop's own short notes
 * the chat and the side assistant read on every turn ("bize 'siz' diye
 * hitap et", "kargo 150 TL üstü ücretsiz"). Written by the owner and
 * admins only; a note the assistant offered is kept only on a person's
 * click (`source` `assistant`). No personal data: a text the pattern
 * filter catches is refused, never kept. `created_by` and `updated_by`
 * are staff user ids, emptied when that person leaves.
 */
export const AiShopNote = model
  .define("ai_shop_note", {
    id: model.id({ prefix: "ainote" }).primaryKey(),
    /** At most 300 characters (`NOTE_LIMITS`); one line or a few. */
    text: model.text(),
    /** `person` (written) | `assistant` (offered in the chat, kept on a click). */
    source: model.text(),
    created_by: model.text().nullable(),
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["created_at"], where: "deleted_at IS NULL" }])
