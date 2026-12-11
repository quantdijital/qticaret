import { model } from "@medusajs/framework/utils"

/**
 * A one-step sign-in's handoff (adr/0094 Ek 2026-12-11b): the control
 * plane asked this shop with the member's password, the password matched,
 * and the app redeems the handoff here once, within a minute. Only its
 * keyed hash is kept. `mfa_challenge` is the shop's own 2FA challenge the
 * password opened (`{ id, methods }`, nothing secret): redeemed, the app
 * meets that challenge as after Medusa's own sign-in.
 */
export const StaffAppHandoff = model
  .define("staff_app_handoff", {
    id: model.id({ prefix: "apphof" }).primaryKey(),
    handoff_hash: model.text(),
    user_id: model.text(),
    auth_identity_id: model.text(),
    mfa_challenge: model.json().nullable(),
    expires_at: model.dateTime(),
    used_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["handoff_hash"], unique: true, where: "deleted_at IS NULL" }])
