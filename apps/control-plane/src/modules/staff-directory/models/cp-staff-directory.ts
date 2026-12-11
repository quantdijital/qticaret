import { model } from "@medusajs/framework/utils"

/**
 * One staff e-mail of one shop, as the shop last reported it (adr/0094 Ek
 * 2026-12-11 §5): never the address, only its keyed hash (`CP_HASH_KEY`,
 * lib/app-entry/email-hash.ts). The entry gate finds an e-mail's shops by
 * it; the shop's whole set is replaced with each signed report
 * (`reported_at`, the shop's own time: an older report never replaces a
 * newer one). Rows are deleted outright, never soft-deleted.
 */
export const CpStaffDirectory = model
  .define("cp_staff_directory", {
    id: model.id({ prefix: "cpsd" }).primaryKey(),
    tenant_id: model.text(),
    email_hash: model.text(),
    reported_at: model.dateTime(),
  })
  .indexes([{ on: ["tenant_id", "email_hash"], unique: true }, { on: ["email_hash"] }])
