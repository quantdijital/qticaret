import { model } from "@medusajs/framework/utils"

/** The kinds of device a push reaches: a browser, or a store app by its FCM token (adr/0094 §9). */
export const PUSH_DEVICE_KINDS = ["web", "fcm"] as const

/**
 * A staff member's device that gets the bell's alerts as push (adr/0094
 * §4, §9): one browser subscription or app token each. Personal and short-lived: the
 * member's own, gone when they leave the team, when the push service says
 * it is gone, when their sign-in's security changes (password, sessions,
 * 2FA, role), or 90 days after its browser last registered it
 * (docs/kvkk-envanter.md §4).
 * The subscription (its address and keys) or the app token is sealed (Ş); found by a
 * keyed hash of the address or token. No customer's data is kept here.
 */
export const StaffPushDevice = model
  .define("staff_push_device", {
    id: model.id({ prefix: "spdev" }).primaryKey(),
    user_id: model.text(),
    kind: model.enum([...PUSH_DEVICE_KINDS]).default("web"),
    /** HMAC of the subscription's address or the app token (`PII_HASH_KEY`): one row per device. */
    endpoint_hash: model.text(),
    /** `{ endpoint, p256dh, auth }` or `{ token, platform }`, sealed (`PII_ENCRYPTION_KEY`). */
    sealed: model.text(),
    /** The member's own name for it ("iPhone", "Chrome · Mac"). */
    label: model.text(),
    /** The alert groups (`ALERT_GROUPS`) this device gets. */
    groups: model.json(),
    /** When the device last registered or took a push: shown to its owner only. */
    last_seen_at: model.dateTime(),
    /**
     * When the browser last registered the subscription: the 90 days count
     * from here, never from a push (security review B2), so a device keeps
     * its place only while its own browser renews it.
     */
    registered_at: model.dateTime(),
    /** Failed sends in a row; at the limit the device is dropped. */
    failure_count: model.number().default(0),
  })
  .indexes([
    { on: ["endpoint_hash"], unique: true, where: "deleted_at IS NULL" },
    { on: ["user_id"], where: "deleted_at IS NULL" },
    { on: ["registered_at"], where: "deleted_at IS NULL" },
  ])
