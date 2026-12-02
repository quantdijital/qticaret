import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * A customer's question on a marketplace listing (entegrator-ozellikleri.md
 * §7.1, `lib/marketplaces/questions.ts`): read every fifteen minutes,
 * answered from the panel (`answer_state`) or on the marketplace's own
 * panel (`answer_source` `remote`). Never shown on the storefront. The
 * asker's name is kept masked; the text may hold personal data: dropped a
 * year after its last change, or erased by hand (`erased_at`; KVKK
 * envanteri "Pazaryeri müşteri sorusu").
 */
export const MarketplaceQuestion = model
  .define("marketplace_question", {
    id: model.id({ prefix: "mpq" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    remote_id: model.text(),
    product_main_id: model.text().nullable(),
    product_name: model.text().nullable(),
    web_url: model.text().nullable(),
    text: model.text(),
    user_name: model.text().nullable(),
    public: model.boolean().default(true),
    /** Ours: waiting, pending_approval, answered, rejected, reported, unknown. */
    status: model.text(),
    remote_status: model.text(),
    asked_at: model.dateTime(),
    answer_text: model.text().nullable(),
    answered_at: model.dateTime().nullable(),
    /** Who wrote the answer in force: `ours` (the panel) or `remote` (the marketplace's panel). */
    answer_source: model.text().nullable(),
    /** Our answer's send: `sending` (claimed), `sent`, `failed`. */
    answer_state: model.text().nullable(),
    answer_attempted_at: model.dateTime().nullable(),
    answer_error: model.text().nullable(),
    answered_by: model.text().nullable(),
    reject_reason: model.text().nullable(),
    erased_at: model.dateTime().nullable(),
    last_read_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "remote_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["channel", "market", "status", "asked_at"], where: "deleted_at IS NULL" },
  ])
