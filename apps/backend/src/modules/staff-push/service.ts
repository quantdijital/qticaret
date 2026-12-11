import { MedusaService } from "@medusajs/framework/utils"
import { decryptPii, encryptPii, hashPii, parseKey } from "@qticaret/server-kit"
import { FCM_PLATFORMS, isFcmToken } from "../../lib/staff-push/fcm-token"
import type { FcmPlatform } from "../../lib/staff-push/fcm-token"
import { renewalOf } from "../../lib/staff-push/renewal"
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

/** A browser's subscription to save. */
export type WebRegisterInput = RegisterCommon & {
  subscription: PushSubscriptionValue
  fcm?: undefined
}

/** A store app's token to save. */
export type FcmRegisterInput = RegisterCommon & { fcm: FcmTokenValue; subscription?: undefined }

/** A browser's subscription, or a store app's token: one of the two. */
export type RegisterDeviceInput = WebRegisterInput | FcmRegisterInput

/** A device saved: the row now, the row it changed (null: made new), a row it dropped. */
export interface RegisterResult {
  device: StaffPushDeviceRow
  before: StaffPushDeviceRow | null
  dropped: StaffPushDeviceRow | null
}

/** What a registration stores: its kind, the hash it is found by, the seal. */
interface Seal {
  kind: "web" | "fcm"
  endpoint_hash: string
  sealed: string
}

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

  private sealOf(input: RegisterDeviceInput): Seal {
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
  async register(input: RegisterDeviceInput): Promise<RegisterResult> {
    const seal = this.sealOf(input)
    const before = await this.rowByHash(seal.endpoint_hash)
    const device = before
      ? await this.updateStaffPushDevices({ id: before.id, ...this.valuesOf(input, before, seal) })
      : await this.createStaffPushDevices({
          endpoint_hash: seal.endpoint_hash,
          ...this.valuesOf(input, null, seal),
        })
    return { device: device as unknown as StaffPushDeviceRow, before, dropped: null }
  }

  /**
   * A subscription the push service renewed, saved in the old one's place
   * (security review, PR #734; lib/staff-push/renewal.ts): only for the
   * member the old one was saved for, never for whoever's session sent it.
   * Null when refused. Gives the rows changed and dropped, for the
   * workflow's compensation. A browser's only: an app's token has no renewal.
   */
  async renew(input: WebRegisterInput, oldEndpoint: string): Promise<RegisterResult | null> {
    const [old, fresh] = await Promise.all([
      this.rowOf(oldEndpoint),
      this.rowOf(input.subscription.endpoint),
    ])
    const way = renewalOf(input.user_id, old, fresh)
    if (way === "refuse") {
      return null
    }
    if (way === "renew") {
      const saved = await this.register(input)
      const dropped = old && old.id !== saved.device.id ? old : null
      if (dropped) {
        await this.deleteStaffPushDevices([dropped.id])
      }
      return { ...saved, dropped }
    }
    // `replace`: the member's old row takes the new subscription, its groups kept
    if (!old) {
      return null
    }
    const before = old
    const seal = this.sealOf(input)
    const device = await this.updateStaffPushDevices({
      id: before.id,
      endpoint_hash: seal.endpoint_hash,
      ...this.valuesOf(input, before, seal),
    })
    return { device: device as unknown as StaffPushDeviceRow, before, dropped: null }
  }

  /** A browser subscription's row, found by its address's hash. */
  private rowOf(endpoint: string): Promise<StaffPushDeviceRow | null> {
    return this.rowByHash(this.endpointHashOf(endpoint))
  }

  private async rowByHash(endpoint_hash: string): Promise<StaffPushDeviceRow | null> {
    const rows = await this.listStaffPushDevices({ endpoint_hash }, { take: 1 })
    return (rows[0] as StaffPushDeviceRow | undefined) ?? null
  }

  /** A registration's values; the groups kept from the member's own row. */
  private valuesOf(
    input: RegisterDeviceInput,
    before: StaffPushDeviceRow | null,
    seal: Pick<Seal, "kind" | "sealed">
  ) {
    const now = new Date()
    const groups = input.groups ?? (before?.user_id === input.user_id ? groupsOf(before) : null)
    return {
      user_id: input.user_id,
      kind: seal.kind,
      sealed: seal.sealed,
      label: input.label,
      // A JSON column: the generated types read it as an object
      groups: (groups ?? input.default_groups) as unknown as Record<string, unknown>,
      // Registered now: the retention's clock starts again (security review B2)
      last_seen_at: now,
      registered_at: now,
      failure_count: 0,
    }
  }
}

export default StaffPushModuleService
