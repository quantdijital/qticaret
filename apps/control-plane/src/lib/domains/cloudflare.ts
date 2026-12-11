import { readCapped } from "../mailbox/read-capped"

/**
 * Cloudflare for SaaS (adr/0061 Ek 2026-12-11): a shop's proved custom
 * domain becomes a custom hostname of the platform's zone, so Cloudflare
 * issues its certificate and proxies it to the fallback origin. Only the
 * custom hostname endpoints are called
 * (`/zones/{zone}/custom_hostnames`, api.cloudflare.com/client/v4), with a
 * token limited to the zone's "SSL and Certificates: Edit".
 *
 * The token is never logged nor put in an error: an error carries its code
 * only (`EdgeError`). No redirect is followed (the token would go with it),
 * each call is held to 10 seconds and its answer to 512 KB.
 */

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4"
export const CLOUDFLARE_TIMEOUT_MS = 10_000
export const CLOUDFLARE_ANSWER_MAX_BYTES = 512 * 1024
/** Cloudflare's "Duplicate custom hostname found." */
const DUPLICATE = 1406

export type EdgeErrorCode = "unreachable" | "unauthorized" | "rejected"

export class EdgeError extends Error {
  constructor(
    readonly code: EdgeErrorCode,
    /** Cloudflare's first error code, when it gave one (a number, never a message). */
    readonly cloudflareCode: number | null = null
  ) {
    super(`cloudflare.${code}${cloudflareCode === null ? "" : `.${String(cloudflareCode)}`}`)
    this.name = "EdgeError"
  }
}

/** A TXT record the domain's owner may have to publish for Cloudflare. */
export interface EdgeRecord {
  /** `certificate`: the certificate's DCV (TXT method or a renewal); `ownership`: hostname pre-validation. */
  purpose: "certificate" | "ownership"
  name: string
  value: string
}

/** The records as a row keeps them (a JSON object column). */
// A type, not an interface: the model's JSON column takes only index-signature-compatible objects
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type EdgeRecordSet = { items: EdgeRecord[] }

/** A row's JSON read back as records (anything else: none). */
export function readRecordSet(raw: unknown): EdgeRecordSet | null {
  const items = (raw as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) {
    return null
  }
  return {
    items: items.flatMap((each: unknown) => {
      const row = record(each)
      const purpose = row["purpose"]
      const name = text(row["name"])
      const value = text(row["value"])
      return (purpose === "certificate" || purpose === "ownership") && name && value
        ? [{ purpose, name, value }]
        : []
    }),
  }
}

/** A custom hostname as we keep it: its id, Cloudflare's two statuses and the TXT records it asks for. */
export interface EdgeHostname {
  id: string
  hostname: string
  /** Hostname activation: `pending`, `active`, `moved`, `blocked`, `deleted`… */
  status: string
  /** Certificate: `initializing`, `pending_validation`, `pending_issuance`, `active`… null: none yet. */
  ssl_status: string | null
  records: EdgeRecord[]
}

/** How Cloudflare validates the certificate: `http` needs only the CNAME (it answers the token at its edge). */
export type EdgeSslMethod = "http" | "txt"

export interface EdgeClient {
  /** The hostname's custom hostname, made when there is none (a duplicate is looked up). */
  ensure(hostname: string): Promise<{ hostname: EdgeHostname; created: boolean }>
  /** Its current state; null when Cloudflare no longer has it. */
  get(id: string): Promise<EdgeHostname | null>
  /** Validation started again (the same `ssl` sent back: Cloudflare resets its backoff). */
  refresh(id: string): Promise<EdgeHostname | null>
  /** Removed with its certificates; one already gone is fine. */
  remove(id: string): Promise<void>
  /**
   * The hostname's custom hostname removed when we hold no id for it (one
   * made whose answer was lost); none on Cloudflare is fine.
   */
  removeHostname(hostname: string): Promise<void>
}

export interface EdgeClientOptions {
  token: string
  zoneId: string
  sslMethod?: EdgeSslMethod
  fetch?: Fetch
  /** The API's base; tests only. */
  api?: string
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

/** A custom hostname of Cloudflare's answer, read defensively; null when it is not one. */
export function readHostname(raw: unknown): EdgeHostname | null {
  const row = record(raw)
  const id = text(row["id"])
  const hostname = text(row["hostname"])
  if (!id || !hostname) {
    return null
  }
  const ssl = record(row["ssl"])
  const records: EdgeRecord[] = []
  const validation = Array.isArray(ssl["validation_records"]) ? ssl["validation_records"] : []
  for (const each of validation) {
    const name = text(record(each)["txt_name"])
    const value = text(record(each)["txt_value"])
    if (name && value) {
      records.push({ purpose: "certificate", name, value })
    }
  }
  const ownership = record(row["ownership_verification"])
  const ownName = text(ownership["name"])
  const ownValue = text(ownership["value"])
  if (text(ownership["type"]) === "txt" && ownName && ownValue) {
    records.push({ purpose: "ownership", name: ownName, value: ownValue })
  }
  return {
    id,
    hostname: hostname.toLowerCase(),
    status: text(row["status"]) ?? "pending",
    ssl_status: text(ssl["status"]),
    records: records.slice(0, 8),
  }
}

interface Envelope {
  success: boolean
  result: unknown
  code: number | null
}

export function createEdgeClient(options: EdgeClientOptions): EdgeClient {
  const doFetch = options.fetch ?? fetch
  const base = `${options.api ?? CLOUDFLARE_API}/zones/${encodeURIComponent(options.zoneId)}/custom_hostnames`
  const ssl = {
    method: options.sslMethod ?? "http",
    type: "dv",
    settings: { min_tls_version: "1.2" },
  }

  const call = async (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown
  ): Promise<{ status: number; envelope: Envelope }> => {
    let response: Response
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${options.token}`,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(CLOUDFLARE_TIMEOUT_MS),
      })
    } catch {
      throw new EdgeError("unreachable")
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => undefined)
      throw new EdgeError("unauthorized")
    }
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel().catch(() => undefined)
      throw new EdgeError("unreachable")
    }
    let raw: string | null
    try {
      raw = await readCapped(response, CLOUDFLARE_ANSWER_MAX_BYTES)
    } catch {
      throw new EdgeError("unreachable")
    }
    let parsed: Record<string, unknown> = {}
    try {
      parsed = record(raw ? JSON.parse(raw) : null)
    } catch {
      // Not JSON: judged by the status below
    }
    const errors = Array.isArray(parsed["errors"]) ? parsed["errors"] : []
    const first = record(errors[0])["code"]
    return {
      status: response.status,
      envelope: {
        success: parsed["success"] === true && response.ok,
        result: parsed["result"],
        code: typeof first === "number" ? first : null,
      },
    }
  }

  const one = async (method: "GET" | "POST" | "PATCH", path: string, body?: unknown) => {
    const { status, envelope } = await call(method, path, body)
    if (status === 404) {
      return null
    }
    const found = envelope.success ? readHostname(envelope.result) : null
    if (!found) {
      throw new EdgeError("rejected", envelope.code)
    }
    return found
  }

  const find = async (hostname: string): Promise<EdgeHostname | null> => {
    const { envelope } = await call("GET", `?hostname=${encodeURIComponent(hostname)}`)
    if (!envelope.success || !Array.isArray(envelope.result)) {
      throw new EdgeError("rejected", envelope.code)
    }
    // The filter may match more than the exact name: only that one counts
    for (const each of envelope.result) {
      const found = readHostname(each)
      if (found?.hostname === hostname) {
        return found
      }
    }
    return null
  }

  const path = (id: string) => `/${encodeURIComponent(id)}`

  const remove = async (id: string): Promise<void> => {
    const { status, envelope } = await call("DELETE", path(id))
    if (status !== 404 && !envelope.success) {
      throw new EdgeError("rejected", envelope.code)
    }
  }

  return {
    ensure: async (hostname) => {
      const existing = await find(hostname)
      if (existing) {
        return { hostname: existing, created: false }
      }
      const { envelope } = await call("POST", "", { hostname, ssl })
      const made = envelope.success ? readHostname(envelope.result) : null
      if (made) {
        return { hostname: made, created: true }
      }
      // Made meanwhile (a manual check and the job at once): that one is ours
      if (envelope.code === DUPLICATE) {
        const again = await find(hostname)
        if (again) {
          return { hostname: again, created: false }
        }
      }
      throw new EdgeError("rejected", envelope.code)
    },
    get: (id) => one("GET", path(id)),
    refresh: (id) => one("PATCH", path(id), { ssl }),
    remove,
    removeHostname: async (hostname) => {
      const found = await find(hostname)
      if (found) {
        await remove(found.id)
      }
    },
  }
}
