import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { sendFcm } from "../../lib/clients/fcm"
import type { FcmAnswer, FcmOutcome } from "../../lib/clients/fcm"
import { sendWebPush } from "../../lib/clients/web-push"
import { pushEndpointOf } from "../../lib/staff-push/endpoint"
import { fcmAccountOf } from "../../lib/staff-push/fcm-account"
import type { PushPayload } from "../../lib/staff-push/payload"
import { vapidOf } from "../../lib/staff-push/vapid"
import { STAFF_PUSH_MODULE } from "../../modules/staff-push"
import type StaffPushModuleService from "../../modules/staff-push/service"
import type { PushSubscriptionValue, StaffPushDeviceRow } from "../../modules/staff-push/service"

/** Failed sends in a row after which a device is dropped (adr/0094 §4). */
export const MAX_FAILURES = 5
// Pushes in flight at once: a big team's devices are not hit all together
const CONCURRENCY = 10

export interface PushSend {
  device_id: string
  payload: PushPayload
}

/** A browser's outcome (`sent`, `gone`, `failed`) or an app's, which may also be `unsent`. */
export interface PushResult {
  device_id: string
  outcome: FcmOutcome
}

/**
 * A sealed subscription as it is sent: its address checked again and in its
 * canonical WHATWG form (security review B1), the one web-push's legacy
 * parser reads the same way; an address no longer taken reads as none.
 */
function sendable(subscription: PushSubscriptionValue | null): PushSubscriptionValue | null {
  const endpoint = subscription ? pushEndpointOf(subscription.endpoint) : null
  return subscription && endpoint ? { ...subscription, endpoint } : null
}

type DeviceRow = Pick<StaffPushDeviceRow, "id" | "sealed"> & { kind?: StaffPushDeviceRow["kind"] }
type Sender = (payload: PushPayload) => Promise<FcmAnswer>

const answered = async (outcome: Promise<FcmOutcome>): Promise<FcmAnswer> => ({
  outcome: await outcome,
  backOff: false,
})

/**
 * One device's pushes, one after another: once FCM asks to wait (429,
 * `Retry-After`) the rest are not sent this round, `unsent` (security
 * review L1).
 */
async function sendInTurn(
  device_id: string,
  payloads: PushPayload[],
  send: Sender
): Promise<PushResult[]> {
  const results: PushResult[] = []
  let waiting = false
  for (const payload of payloads) {
    if (waiting) {
      results.push({ device_id, outcome: "unsent" })
      continue
    }
    const answer = await send(payload)
    waiting = answer.backOff
    results.push({ device_id, outcome: answer.outcome })
  }
  return results
}

/**
 * The pushes sent, each once: a browser's while this server has VAPID
 * keys, an app's while it has the FCM account (adr/0094 §9); a device whose
 * kind is off here is left alone. Devices are sent to side by side, a
 * device's pushes in turn. The subscription or token is opened here and
 * never leaves.
 */
export async function sendPushes(
  container: Pick<MedusaContainer, "resolve">,
  sends: PushSend[]
): Promise<PushResult[]> {
  const vapid = vapidOf()
  const fcm = fcmAccountOf()
  if ((!vapid && !fcm) || sends.length === 0) {
    return []
  }
  const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
  const ids = [...new Set(sends.map((send) => send.device_id))]
  const rows = (await service.listStaffPushDevices(
    { id: ids },
    { select: ["id", "kind", "sealed"], take: ids.length }
  )) as DeviceRow[]
  // A seal that no longer opens (a changed key): the device cannot be reached again
  const senders = new Map(
    rows.flatMap((row): [string, Sender][] => {
      if (row.kind === "fcm") {
        const token = service.fcmTokenOf(row)?.token
        return fcm
          ? [[row.id, (payload) => (token ? sendFcm(fcm, token, payload) : answered(gone()))]]
          : []
      }
      const subscription = sendable(service.subscriptionOf(row))
      return vapid
        ? [
            [
              row.id,
              (payload) =>
                answered(
                  subscription ? sendWebPush(subscription, JSON.stringify(payload), vapid) : gone()
                ),
            ],
          ]
        : []
    })
  )
  // A device removed meanwhile, or of a kind off here: nothing to send, nothing to record
  const due = new Map<string, { send: Sender; payloads: PushPayload[] }>()
  for (const { device_id, payload } of sends) {
    const send = senders.get(device_id)
    if (send) {
      const entry = due.get(device_id) ?? { send, payloads: [] }
      entry.payloads.push(payload)
      due.set(device_id, entry)
    }
  }
  const devices = [...due]
  const results: PushResult[] = []
  for (let start = 0; start < devices.length; start += CONCURRENCY) {
    const batch = devices.slice(start, start + CONCURRENCY)
    const done = await Promise.all(
      batch.map(([device_id, { send, payloads }]) => sendInTurn(device_id, payloads, send))
    )
    results.push(...done.flat())
  }
  return results
}

const gone = (): Promise<FcmOutcome> => Promise.resolve("gone")

/**
 * The pushes sent (`sendPushes`). A push cannot be called back: this step
 * has no compensation; what it learnt of each device is written by the
 * next (`recordPushOutcomesStep`), whose compensation undoes only that.
 */
export const sendPushesStep = createStep(
  "staff-push-send",
  async (sends: PushSend[], { container }) => new StepResponse(await sendPushes(container, sends))
)

type Change =
  | { id: string; action: "delete" }
  | { id: string; action: "update"; failure_count: number; last_seen_at?: Date }

/**
 * What the results say of each device: gone, reached, or failing once
 * more. `unsent` (this server's own fault) says nothing of it.
 */
export function changesOf(results: PushResult[], rows: StaffPushDeviceRow[]): Change[] {
  return rows.flatMap((row): Change[] => {
    const mine = results.filter(
      (result) => result.device_id === row.id && result.outcome !== "unsent"
    )
    if (mine.length === 0) {
      return []
    }
    if (mine.some((result) => result.outcome === "gone")) {
      return [{ id: row.id, action: "delete" }]
    }
    if (mine.some((result) => result.outcome === "sent")) {
      return [{ id: row.id, action: "update", failure_count: 0, last_seen_at: new Date() }]
    }
    // One failure a round at most: a burst of alerts does not drop a device at once (L1)
    const failures = row.failure_count + 1
    return failures >= MAX_FAILURES
      ? [{ id: row.id, action: "delete" }]
      : [{ id: row.id, action: "update", failure_count: failures }]
  })
}

/**
 * What the sends learnt, written: a gone device deleted, a reached one
 * seen now and its failures forgotten, a failing one counted, dropped at
 * `MAX_FAILURES`. Undone, the rows come back as they were.
 */
export const recordPushOutcomesStep = createStep(
  "staff-push-record",
  async (results: PushResult[], { container }) => {
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    const ids = [...new Set(results.map((result) => result.device_id))]
    if (ids.length === 0) {
      return new StepResponse<number, StaffPushDeviceRow[]>(0, [])
    }
    const before = (await service.listStaffPushDevices(
      { id: ids },
      { take: ids.length }
    )) as StaffPushDeviceRow[]
    const changes = changesOf(results, before)
    const gone = changes.flatMap((change) => (change.action === "delete" ? [change.id] : []))
    const updates = changes.flatMap((change) =>
      change.action === "update"
        ? [
            {
              id: change.id,
              failure_count: change.failure_count,
              ...(change.last_seen_at ? { last_seen_at: change.last_seen_at } : {}),
            },
          ]
        : []
    )
    if (gone.length > 0) {
      await service.deleteStaffPushDevices(gone)
    }
    if (updates.length > 0) {
      await service.updateStaffPushDevices(updates)
    }
    return new StepResponse(gone.length, before)
  },
  async (before: StaffPushDeviceRow[] | undefined, { container }) => {
    if (!before?.length) {
      return
    }
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    const left = new Set(
      (
        (await service.listStaffPushDevices(
          { id: before.map((row) => row.id) },
          { select: ["id"], take: before.length }
        )) as { id: string }[]
      ).map((row) => row.id)
    )
    const restore = (row: StaffPushDeviceRow) => ({
      id: row.id,
      failure_count: row.failure_count,
      last_seen_at: new Date(row.last_seen_at),
    })
    const back = before.filter((row) => left.has(row.id)).map(restore)
    const deleted = before
      .filter((row) => !left.has(row.id))
      .map((row) => ({
        ...restore(row),
        user_id: row.user_id,
        kind: row.kind,
        endpoint_hash: row.endpoint_hash,
        sealed: row.sealed,
        label: row.label,
        groups: row.groups as Record<string, unknown>,
        registered_at: new Date(row.registered_at),
      }))
    if (back.length > 0) {
      await service.updateStaffPushDevices(back)
    }
    if (deleted.length > 0) {
      await service.createStaffPushDevices(deleted)
    }
  }
)
