import { MedusaService } from "@medusajs/framework/utils"
import { decryptPii, encryptPii, hashPii, parseKey } from "@qticaret/server-kit"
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

export interface RegisterDeviceInput {
  user_id: string
  subscription: PushSubscriptionValue
  label: string
  /** The member's own choice; absent: kept for their own device, else `default_groups`. */
  groups?: string[] | undefined
  /** What a new device gets: every group the member's role sees. */
  default_groups: string[]
}

const SEAL = "staff-push.subscription"
const HASH = "staff-push.endpoint"

/** The groups a row holds; anything unreadable reads as none. */
export const groupsOf = (row: Pick<StaffPushDeviceRow, "groups">): string[] =>
  Array.isArray(row.groups) ? row.groups.filter((g): g is string => typeof g === "string") : []

/**
 * Staff members' push devices (adr/0094 §4): the subscription sealed, found
 * by a keyed hash of its address, never returned to a page.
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

  /** A row's subscription; a seal that does not open (a changed key) reads as none. */
  subscriptionOf(row: Pick<StaffPushDeviceRow, "sealed">): PushSubscriptionValue | null {
    try {
      const value = JSON.parse(decryptPii(row.sealed, this.encryptionKey, SEAL)) as unknown
      const { endpoint, keys } = (value ?? {}) as Partial<PushSubscriptionValue>
      return typeof endpoint === "string" &&
        typeof keys?.p256dh === "string" &&
        typeof keys.auth === "string"
        ? { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
        : null
    } catch {
      return null
    }
  }

  /**
   * A browser's subscription saved for a member, one row per subscription:
   * registered again (a renewed key, another member signed in on the same
   * browser) it is taken over, its failures forgotten. Gives the row before,
   * for the workflow's compensation.
   */
  async register(
    input: RegisterDeviceInput
  ): Promise<{ device: StaffPushDeviceRow; before: StaffPushDeviceRow | null }> {
    const endpoint_hash = this.endpointHashOf(input.subscription.endpoint)
    const rows = await this.listStaffPushDevices({ endpoint_hash }, { take: 1 })
    const before = (rows[0] as StaffPushDeviceRow | undefined) ?? null
    const now = new Date()
    const groups = input.groups ?? (before?.user_id === input.user_id ? groupsOf(before) : null)
    const values = {
      user_id: input.user_id,
      sealed: encryptPii(JSON.stringify(input.subscription), this.encryptionKey, SEAL),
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
      : await this.createStaffPushDevices({ kind: "web", endpoint_hash, ...values })
    return { device: device as unknown as StaffPushDeviceRow, before }
  }
}

export default StaffPushModuleService
