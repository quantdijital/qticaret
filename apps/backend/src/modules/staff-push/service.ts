import { MedusaService } from "@medusajs/framework/utils"
import { decryptPii, encryptPii, hashPii, parseKey } from "@qticaret/server-kit"
import { FCM_PLATFORMS, isFcmToken } from "../../lib/staff-push/fcm-token"
import type { FcmPlatform } from "../../lib/staff-push/fcm-token"
import { StaffPushDevice } from "./models/staff-push-device"

export interface StaffPushOptions {
  hashKey: string
  encryptionKey: string
}

/** A browser's push subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionValue {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** A store app's FCM registration token and the phone it is on (adr/0094 §9). */
export interface FcmTokenValue {
  token: string
  platform: FcmPlatform
}

/** A device row as stored (the subscription sealed). */
export interface StaffPushDeviceRow {
  id: string
  user_id: string
  kind: "web" | "fcm"
  endpoint_hash: string
  sealed: string
  label: string
  groups: unknown
  last_seen_at: Date | string
  registered_at: Date | string
  failure_count: number
  created_at?: Date | string
}

interface RegisterCommon {
  user_id: string
  label: string
  /** The member's own choice; absent: kept for their own device, else `default_groups`. */
  groups?: string[] | undefined
  /** What a new device gets: every group the member's role sees. */
  default_groups: string[]
}

/** A browser's subscription, or a store app's token: one of the two. */
export type RegisterDeviceInput = RegisterCommon &
  (
    | { subscription: PushSubscriptionValue; fcm?: undefined }
    | { fcm: FcmTokenValue; subscription?: undefined }
  )

const SEAL = "staff-push.subscription"
const HASH = "staff-push.endpoint"
// An app's token in seals and hashes of its own: never read as a browser's
const SEAL_FCM = "staff-push.fcm"
const HASH_FCM = "staff-push.fcm-token"

/** The groups a row holds; anything unreadable reads as none. */
export const groupsOf = (row: Pick<StaffPushDeviceRow, "groups">): string[] =>
  Array.isArray(row.groups) ? row.groups.filter((g): g is string => typeof g === "string") : []

/**
 * Staff members' push devices (adr/0094 §4, §9): a browser's subscription
 * or an app's FCM token, sealed, found by a keyed hash, never returned to
 * a page.
 */
class StaffPushModuleService extends MedusaService({ StaffPushDevice }) {
  private readonly hashKey: Buffer
  private readonly encryptionKey: Buffer

  constructor(container: Record<string, unknown>, options: StaffPushOptions) {
    // eslint-disable-next-line prefer-rest-params -- MedusaService needs every constructor argument
    super(...arguments)
    this.hashKey = parseKey(options.hashKey, "staff-push hashKey")
    this.encryptionKey = parseKey(options.encryptionKey, "staff-push encryptionKey")
  }

  /** The keyed hash a subscription is found by. */
  endpointHashOf(endpoint: string): string {
    return hashPii(endpoint, this.hashKey, HASH)
  }

  /** The keyed hash an app's token is found by. */
  fcmTokenHashOf(token: string): string {
    return hashPii(token, this.hashKey, HASH_FCM)
  }

  /** A seal's JSON object; one that does not open (a changed key, another context) reads as empty. */
  private open(sealed: string, context: string): Record<string, unknown> {
    try {
      const value = JSON.parse(decryptPii(sealed, this.encryptionKey, context)) as unknown
      return value && typeof value === "object" ? (value as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }

  /** A row's subscription; a seal that does not open (a changed key, an app's token) reads as none. */
  subscriptionOf(row: Pick<StaffPushDeviceRow, "sealed">): PushSubscriptionValue | null {
    const { endpoint, keys } = this.open(row.sealed, SEAL) as Partial<PushSubscriptionValue>
    return typeof endpoint === "string" &&
      typeof keys?.p256dh === "string" &&
      typeof keys.auth === "string"
      ? { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
      : null
  }

  /** A row's app token; a seal that does not open (a changed key, a browser's) reads as none. */
  fcmTokenOf(row: Pick<StaffPushDeviceRow, "sealed">): FcmTokenValue | null {
    const { token, platform } = this.open(row.sealed, SEAL_FCM)
    const phone = FCM_PLATFORMS.find((each) => each === platform)
    return typeof token === "string" && isFcmToken(token) && phone
      ? { token, platform: phone }
      : null
  }

  private sealOf(input: RegisterDeviceInput) {
    return input.fcm
      ? {
          kind: "fcm" as const,
          endpoint_hash: this.fcmTokenHashOf(input.fcm.token),
          sealed: encryptPii(
            JSON.stringify({ token: input.fcm.token, platform: input.fcm.platform }),
            this.encryptionKey,
            SEAL_FCM
          ),
        }
      : {
          kind: "web" as const,
          endpoint_hash: this.endpointHashOf(input.subscription.endpoint),
          sealed: encryptPii(JSON.stringify(input.subscription), this.encryptionKey, SEAL),
        }
  }

  /**
   * A browser's subscription or an app's token saved for a member, one row
   * each: registered again (a renewed key, another member signed in on the
   * same device) it is taken over, its failures forgotten. Gives the row
   * before, for the workflow's compensation.
   */
  async register(
    input: RegisterDeviceInput
  ): Promise<{ device: StaffPushDeviceRow; before: StaffPushDeviceRow | null }> {
    const { kind, endpoint_hash, sealed } = this.sealOf(input)
    const rows = await this.listStaffPushDevices({ endpoint_hash }, { take: 1 })
    const before = (rows[0] as StaffPushDeviceRow | undefined) ?? null
    const now = new Date()
    const groups = input.groups ?? (before?.user_id === input.user_id ? groupsOf(before) : null)
    const values = {
      user_id: input.user_id,
      kind,
      sealed,
      label: input.label,
      // A JSON column: the generated types read it as an object
      groups: (groups ?? input.default_groups) as unknown as Record<string, unknown>,
      // Registered now: the retention's clock starts again (security review B2)
      last_seen_at: now,
      registered_at: now,
      failure_count: 0,
    }
    const device = before
      ? await this.updateStaffPushDevices({ id: before.id, ...values })
      : await this.createStaffPushDevices({ endpoint_hash, ...values })
    return { device: device as unknown as StaffPushDeviceRow, before }
  }
}

export default StaffPushModuleService
