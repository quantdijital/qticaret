import { model } from "@medusajs/framework/utils"

/**
 * A platform staff member's device that gets the control plane's critical
 * alerts as push (adr/0094 Ek 2026-12-11; the shop's `staff_push_device`,
 * same fields and rules): one browser subscription each. Personal and
 * short-lived: the member's own, gone when they are deactivated, when the
 * push service says it is gone, when their sign-in's security changes
 * (2FA, sessions, role), or 90 days after its browser last registered it
 * (docs/kvkk-envanter.md §5). The subscription (its address and keys) is
 * sealed (Ş, lib/cp-push/seal.ts); it is found by a keyed hash of its
 * address. No shop owner's or customer's data is kept here.
 */
export const CpPushDevice = model
  .define("cp_push_device", {
    id: model.id({ prefix: "cppdev" }).primaryKey(),
    user_id: model.text(),
    /** HMAC of the subscription's address (`CP_HASH_KEY`): one row per browser. */
    endpoint_hash: model.text(),
    /** The subscription `{ endpoint, keys }`, sealed (envelope, `CP_MASTER_KEY`, bound to the member). */
    sealed: model.text(),
    /** The member's own name for it ("iPhone · Safari"). */
    label: model.text(),
    /** The push groups (`CP_PUSH_GROUPS`) this device gets. */
    groups: model.json(),
    /** When the device last registered or took a push: shown to its owner only. */
    last_seen_at: model.dateTime(),
    /**
     * When the browser last registered the subscription: the 90 days count
     * from here, never from a push, so a device keeps its place only while
     * its own browser renews it.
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
