import { model } from "@medusajs/framework/utils"

/** Why an app session ended (adr/0094 Ek 2026-12-11 §2). */
export const APP_SESSION_END_REASONS = [
  "logout",
  "password_change",
  "end_others",
  "staff_removed",
  "reuse",
  /** The owner reset the member's 2FA (their phone lost): every session ends. */
  "mfa_reset",
  /** The member turned their own 2FA off: their other sessions end. */
  "mfa_disabled",
] as const

/**
 * A staff member's sign-in in the native app (adr/0094 Ek 2026-12-11): one
 * row is one session and its whole chain of refresh tokens. Only keyed
 * hashes of the current and the previous refresh token are kept; the MFA
 * facts of the sign-in are copied into every access token it mints.
 */
export const StaffAppSession = model
  .define("staff_app_session", {
    id: model.id({ prefix: "appses" }).primaryKey(),
    user_id: model.text(),
    auth_identity_id: model.text(),
    refresh_hash: model.text(),
    previous_hash: model.text().nullable(),
    /** What the app calls the device ("iPhone 15"), at most 60 characters. */
    device_label: model.text().nullable(),
    mfa_enabled: model.boolean().default(false),
    mfa_completed_at: model.dateTime().nullable(),
    /**
     * When its credentials were last proved: the sign-in, or a password
     * change made from this very session. A session opened before the
     * identity's password changed is refused even if ending it failed.
     */
    opened_at: model.dateTime(),
    last_used_at: model.dateTime(),
    /** Slides with every refresh: 30 days from the last one. */
    expires_at: model.dateTime(),
    revoked_at: model.dateTime().nullable(),
    revoked_reason: model.enum([...APP_SESSION_END_REASONS]).nullable(),
  })
  .indexes([{ on: ["user_id"], where: "deleted_at IS NULL" }])
