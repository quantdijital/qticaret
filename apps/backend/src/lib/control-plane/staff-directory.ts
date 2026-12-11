import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { signRequest } from "@qticaret/server-kit"
import {
  STAFF_DIRECTORY_MAX_BYTES,
  STAFF_DIRECTORY_MAX_EMAILS,
  STAFF_DIRECTORY_PATH,
  STAFF_DIRECTORY_VERSION,
  staffDirectorySchema,
} from "@qticaret/types/control-plane"
import type { StaffDirectory } from "@qticaret/types/control-plane"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { errorSummary, logger } from "../logging"
import { aiGatewayEndpoint } from "./ai-gateway"
import type { AiGatewayEndpoint } from "./ai-gateway"
import { readCapped } from "./read-capped"
import type { Fetch } from "./read-capped"

/**
 * The shop's staff directory for the staff app's entry gate (adr/0094 Ek
 * 2026-12-11 §5): `PUT CONTROL_PLANE_URL/tenant-api/v1/staff-directory`,
 * signed as the pull is (Ek C9), hourly and when the staff change. The
 * whole set each time, as plain addresses over the control-plane link (TLS,
 * or plain HTTP on the internal Docker network; adr/0061 §3.4): the
 * control plane keeps only their keyed hashes (`CP_HASH_KEY`) and replaces
 * this shop's set. `sent_at` is the time the staff were read, so a report
 * read before a change never replaces one read after it (409
 * `staff_directory.out_of_order`, here `superseded`: nothing to do).
 *
 * Transport (the usage report's rules): plain fetch, no redirect, ten
 * seconds, a refusal's key read from at most 1 KB. Unlike the hourly usage
 * report a failed attempt is tried again a few times: each attempt is its
 * own signed request with a fresh nonce, and the same `sent_at`. Unmanaged
 * or unconfigured (a developer's machine), nothing is read or sent. Nothing
 * is thrown, and no address ever reaches a log line: counts and codes only.
 */

const TIMEOUT_MS = 10_000
const REFUSAL_MAX_BYTES = 1024
/** Waits before the second and third attempt; a refusal (429 included) is never tried again. */
export const RETRY_DELAYS_MS: readonly number[] = [1_000, 4_000]

const emailSchema = staffDirectorySchema.shape.emails.element

export type StaffDirectoryResult =
  | { outcome: "not_configured" | "read_failed" | "unreachable" | "sent" | "superseded" }
  | { outcome: "refused"; status: number }

export interface StaffDirectoryOptions {
  /** Tests only: where and how to sign; the shop's configuration otherwise. */
  endpoint?: AiGatewayEndpoint | null | undefined
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
  sleep?: ((ms: number) => Promise<void>) | undefined
}

export interface BuiltStaffDirectory {
  report: StaffDirectory
  /** Addresses the contract would refuse (not an e-mail, too long): left out. */
  dropped: number
  /** Addresses past the contract's cap: left out (the first ones, sorted, go). */
  overflow: number
}

/**
 * The report from the staff's addresses: trimmed, lower-cased (the control
 * plane compares them so), without repeats, sorted, each one the contract
 * accepts, at most its cap. A single bad address would make the control
 * plane refuse the whole set; it is left out instead and counted.
 */
export function buildStaffDirectory(
  tenantId: string,
  emails: readonly string[],
  sentAt: Date
): BuiltStaffDirectory {
  const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()))].sort()
  const valid = unique.filter((email) => emailSchema.safeParse(email).success)
  const kept = valid.slice(0, STAFF_DIRECTORY_MAX_EMAILS)
  const report = staffDirectorySchema.parse({
    version: STAFF_DIRECTORY_VERSION,
    tenant_id: tenantId,
    sent_at: sentAt.toISOString(),
    emails: kept,
  })
  return { report, dropped: unique.length - valid.length, overflow: valid.length - kept.length }
}

/** The addresses of the shop's staff: its users that hold a role (a user without one is refused). */
export async function readStaffEmails(
  container: Pick<MedusaContainer, "resolve">
): Promise<string[]> {
  const users = await container
    .resolve(Modules.USER)
    .listUsers({}, { select: ["id", "email"], take: null })
  const roles = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .rolesOf(users.map((user) => user.id))
  return users.flatMap((user) => (user.email && roles.has(user.id) ? [user.email] : []))
}

// This process's last `sent_at`: two reads in the same millisecond still order
let lastSentAt = 0

/** The read's time, strictly after this process's previous one. */
export function nextSentAt(now: number): Date {
  lastSentAt = Math.max(now, lastSentAt + 1)
  return new Date(lastSentAt)
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

/** The control plane's refusal key (`message`), when the answer is one. */
function refusalOf(text: string | null): string | null {
  if (text === null) {
    return null
  }
  try {
    const message = (JSON.parse(text) as { message?: unknown } | null)?.message
    return typeof message === "string" ? message : null
  } catch {
    return null
  }
}

type Attempt = StaffDirectoryResult | { retry: true }

async function attempt(
  endpoint: AiGatewayEndpoint,
  body: string,
  options: StaffDirectoryOptions
): Promise<Attempt> {
  const headers = signRequest({
    method: "PUT",
    path: STAFF_DIRECTORY_PATH,
    tenantId: endpoint.tenantId,
    body,
    signer: endpoint.signer,
    now: (options.now ?? Date.now)(),
  })
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(`${endpoint.url}${STAFF_DIRECTORY_PATH}`, {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json", accept: "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    logger.warn({ event: "control_plane.staff_directory_unreachable", err: errorSummary(error) })
    return { retry: true }
  }
  if (response.status === 200) {
    // `{ stored: true }` says nothing the shop acts on: not read
    await response.body?.cancel().catch(() => undefined)
    return { outcome: "sent" }
  }
  const key = refusalOf(await readCapped(response, REFUSAL_MAX_BYTES).catch(() => null))
  if (response.status === 409 && key === "staff_directory.out_of_order") {
    return { outcome: "superseded" }
  }
  if (response.status >= 500) {
    logger.warn({ event: "control_plane.staff_directory_failed", status: response.status })
    return { retry: true }
  }
  // A 429 too (PR #737 review M2): asked to slow down, the next attempt would only add to the
  // load. The hourly report, or the next staff change, sends the set again
  return { outcome: "refused", status: response.status }
}

/** Reads the staff and sends the report; the outcome is logged by code and returned. */
export async function sendStaffDirectory(
  container: Pick<MedusaContainer, "resolve">,
  options: StaffDirectoryOptions = {}
): Promise<StaffDirectoryResult> {
  const endpoint = options.endpoint === undefined ? aiGatewayEndpoint() : options.endpoint
  if (endpoint === null) {
    return { outcome: "not_configured" }
  }
  // Taken before the read: a set read earlier carries an earlier time
  const sentAt = nextSentAt((options.now ?? Date.now)())
  let built: BuiltStaffDirectory
  try {
    built = buildStaffDirectory(endpoint.tenantId, await readStaffEmails(container), sentAt)
  } catch (error) {
    logger.error({ event: "control_plane.staff_directory_read_failed", err: errorSummary(error) })
    return { outcome: "read_failed" }
  }
  if (built.dropped > 0 || built.overflow > 0) {
    logger.warn({
      event: "control_plane.staff_directory_trimmed",
      dropped: built.dropped,
      overflow: built.overflow,
    })
  }
  const body = JSON.stringify(built.report)
  if (Buffer.byteLength(body) > STAFF_DIRECTORY_MAX_BYTES) {
    // Unreachable within the contract's caps (500 × 254 bytes); kept as the closed default
    logger.error({ event: "control_plane.staff_directory_too_large" })
    return { outcome: "read_failed" }
  }
  const sleep = options.sleep ?? wait
  for (let index = 0; ; index += 1) {
    const result = await attempt(endpoint, body, options)
    if (!("retry" in result)) {
      return logged(result, built.report.emails.length)
    }
    const delay = RETRY_DELAYS_MS[index]
    if (delay === undefined) {
      return logged({ outcome: "unreachable" }, built.report.emails.length)
    }
    await sleep(delay)
  }
}

function logged(result: StaffDirectoryResult, count: number): StaffDirectoryResult {
  switch (result.outcome) {
    case "sent":
      logger.info({ event: "control_plane.staff_directory_sent", count })
      break
    case "superseded":
      logger.info({ event: "control_plane.staff_directory_superseded" })
      break
    case "refused":
      logger.warn({ event: "control_plane.staff_directory_refused", status: result.status })
      break
    case "unreachable":
      logger.warn({ event: "control_plane.staff_directory_gave_up" })
      break
    case "not_configured":
    case "read_failed":
      // Logged where they happen (or, unconfigured, nothing to say)
      break
  }
  return result
}
