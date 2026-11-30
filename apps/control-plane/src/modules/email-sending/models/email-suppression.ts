import { model } from "@medusajs/framework/utils"

/**
 * An address a shop's e-mail may no longer go to (adr/0090 §2): SES
 * reported a permanent bounce or a complaint for it. Per shop (as SES's
 * `SuppressionScope=TENANT`): another shop still reaches it. The address
 * is kept only as its keyed hash (`CP_HASH_KEY`), never in the clear. The
 * relay refuses it (`suppressed`) and the shop then suppresses it at home.
 */
export const EmailSuppression = model
  .define("email_suppression", {
    id: model.id({ prefix: "emsup" }).primaryKey(),
    tenant_id: model.text(),
    address_hash: model.text(),
    reason: model.enum(["bounce", "complaint"]),
  })
  .indexes([{ on: ["tenant_id", "address_hash"], unique: true, where: "deleted_at IS NULL" }])
