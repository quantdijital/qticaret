import { MedusaService } from "@medusajs/framework/utils"
import { CpPushDevice } from "./models/cp-push-device"

/** A device row as stored (the subscription sealed). */
export interface CpPushDeviceRow {
  id: string
  user_id: string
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
  /** `endpointHashOf(endpoint)` and `sealSubscription(user_id, …)` (lib/cp-push/seal.ts). */
  endpoint_hash: string
  sealed: string
  label: string
  /** The member's own choice; absent: kept for their own device, else `default_groups`. */
  groups?: string[] | undefined
  /** What a new device gets: every group the member's role sees. */
  default_groups: string[]
}

/** The groups a row holds; anything unreadable reads as none. */
export const groupsOf = (row: Pick<CpPushDeviceRow, "groups">): string[] =>
  Array.isArray(row.groups) ? row.groups.filter((g): g is string => typeof g === "string") : []

// A JSON column: the generated types read it as an object
export const groupsValue = (groups: string[]) => groups as unknown as Record<string, unknown>

/**
 * Platform staff's push devices (adr/0094 Ek 2026-12-11): the subscription
 * sealed by the caller (lib/cp-push/seal.ts), found by a keyed hash of its
 * address, never returned to a page.
 */
class CpPushModuleService extends MedusaService({ CpPushDevice }) {
  /** The row of a subscription's address hash, if any. */
  async deviceByHash(endpoint_hash: string): Promise<CpPushDeviceRow | null> {
    const [row] = await this.listCpPushDevices({ endpoint_hash }, { take: 1 })
    return (row as CpPushDeviceRow | undefined) ?? null
  }

  /**
   * A browser's subscription saved for a member, one row per subscription:
   * registered again (a renewed key, another member signed in on the same
   * browser) it is taken over, its failures forgotten. Gives the row
   * before, for the workflow's compensation.
   */
  async register(
    input: RegisterDeviceInput
  ): Promise<{ device: CpPushDeviceRow; before: CpPushDeviceRow | null }> {
    const before = await this.deviceByHash(input.endpoint_hash)
    const now = new Date()
    const groups = input.groups ?? (before?.user_id === input.user_id ? groupsOf(before) : null)
    const values = {
      user_id: input.user_id,
      sealed: input.sealed,
      label: input.label,
      groups: groupsValue(groups ?? input.default_groups),
      // Registered now: the retention's clock starts again
      last_seen_at: now,
      registered_at: now,
      failure_count: 0,
    }
    const device = before
      ? await this.updateCpPushDevices({ id: before.id, ...values })
      : await this.createCpPushDevices({ endpoint_hash: input.endpoint_hash, ...values })
    return { device: device as unknown as CpPushDeviceRow, before }
  }
}

export default CpPushModuleService
