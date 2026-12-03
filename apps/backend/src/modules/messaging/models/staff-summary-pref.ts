import { model } from "@medusajs/framework/utils"

/**
 * A staff member's own word on the summary e-mail (Özet e-postası), and
 * the periods it last went for. `subscribed` null: as the role has it (an
 * owner gets it, anyone else asks for it). The last periods are claimed
 * before a send and given back when it fails, so a period goes once
 * whatever restarts. No address and nothing of a customer is kept here.
 */
export const StaffSummaryPref = model
  .define("staff_summary_pref", {
    id: model.id({ prefix: "ssum" }).primaryKey(),
    user_id: model.text(),
    subscribed: model.boolean().nullable(),
    /** The summary's language: `tr` or `en`. */
    locale: model.text().default("tr"),
    /** The daily summary's last day sent, `YYYY-MM-DD` (Turkey). */
    last_daily: model.text().nullable(),
    /** The weekly summary's last week sent, its first day `YYYY-MM-DD`. */
    last_weekly: model.text().nullable(),
  })
  .indexes([{ on: ["user_id"], unique: true, where: "deleted_at IS NULL" }])
