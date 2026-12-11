import { EdgeError } from "../cloudflare"
import type { EdgeClient, EdgeHostname } from "../cloudflare"
import { NO_EDGE, edgeState, removeEdge, syncEdge, withEdge } from "../edge"
import type { EdgeRow } from "../edge"
import { edgeClient, edgeEnabled } from "../edge-env"
import { domainView } from "../view"
import { PROVED_GAP_MS, nextCheckState } from "../verification"
import type { CheckOutcome, CheckState } from "../verification"

/** A proved custom domain on Cloudflare for SaaS (adr/0061 Ek 2026-12-11). */

const NOW = new Date("2026-12-11T12:00:00Z")
const MINUTE = 60_000
const HOST = "www.oflazknife.com"

const state = (changes: Partial<CheckState> = {}): CheckState => ({
  verification: "pending",
  verification_error: null,
  verified_at: null,
  txt_lost_since: null,
  check_attempts: 3,
  created_at: new Date(NOW.getTime() - 10 * MINUTE),
  ...changes,
})

/** The DNS check's outcome, as F16.7 computes it. */
const checked = (
  routing: "match" | "mismatch" | "missing" | "unknown",
  from: Partial<CheckState> = {}
): CheckOutcome => nextCheckState(state(from), { txt: "match", routing }, NOW)

const cf = (status: string, ssl: string | null, id = "ch_1"): EdgeHostname => ({
  id,
  hostname: HOST,
  status,
  ssl_status: ssl,
  records: [],
})

/** A fake client: what it answers and what it was asked. */
function fakeClient(answer: {
  ensure?: EdgeHostname
  created?: boolean
  get?: EdgeHostname | null
  refresh?: EdgeHostname | null
  fail?: EdgeError
}): EdgeClient & { calls: string[] } {
  const calls: string[] = []
  const run = <T>(name: string, value: T): Promise<T> => {
    calls.push(name)
    return answer.fail ? Promise.reject(answer.fail) : Promise.resolve(value)
  }
  return {
    calls,
    ensure: (hostname) =>
      run(`ensure:${hostname}`, {
        hostname: answer.ensure ?? cf("pending", "initializing"),
        created: answer.created ?? true,
      }),
    get: (id) => run(`get:${id}`, answer.get ?? null),
    refresh: (id) => run(`refresh:${id}`, answer.refresh ?? null),
    remove: (id) => run(`remove:${id}`, undefined),
    removeHostname: (hostname) => run(`removeHostname:${hostname}`, undefined),
  }
}

const row = (changes: Partial<EdgeRow> = {}): EdgeRow => ({
  hostname: HOST,
  verification: "verified",
  ...NO_EDGE,
  ...changes,
})

describe("Cloudflare's statuses read", () => {
  it("is ready only when the hostname and its certificate are both active", () => {
    expect(edgeState(cf("active", "active"))).toBe("ready")
    expect(edgeState(cf("active", "pending_deployment"))).toBe("pending")
    expect(edgeState(cf("pending", "active"))).toBe("pending")
    expect(edgeState(cf("pending", null))).toBe("pending")
    expect(edgeState(cf("moved", "active"))).toBe("failed")
    expect(edgeState(cf("blocked", "pending_validation"))).toBe("failed")
    expect(edgeState(cf("active", "validation_timed_out"))).toBe("failed")
    expect(edgeState(cf("active", "expired"))).toBe("failed")
  })
})

describe("a proved domain's state with Cloudflare for SaaS", () => {
  it("is active only once Cloudflare is ready, not on the CNAME alone", () => {
    const pointing = checked("match")
    expect(pointing.verification).toBe("active")

    const waiting = withEdge(pointing, "pending", "verified", NOW)
    expect(waiting).toMatchObject({ verification: "verified", verification_error: "edge_pending" })
    // Checked again on the pending backoff (at most hourly), not tomorrow
    expect((waiting.next_check_at?.getTime() ?? Infinity) - NOW.getTime()).toBeLessThanOrEqual(
      60 * MINUTE
    )

    const ready = withEdge(pointing, "ready", "verified", NOW)
    expect(ready).toMatchObject({ verification: "active", verification_error: null })
    expect((ready.next_check_at?.getTime() ?? 0) - NOW.getTime()).toBe(PROVED_GAP_MS)
  })

  it("says what the owner must do first: the CNAME before Cloudflare's state", () => {
    const missing = withEdge(checked("missing"), "pending", "verified", NOW)
    expect(missing).toMatchObject({
      verification: "verified",
      verification_error: "routing_missing",
    })
    // Cloudflare ready but the name no longer resolves: not active
    expect(withEdge(checked("missing"), "ready", "active", NOW).verification).toBe("verified")
  })

  it("trusts Cloudflare over the addresses (a customer proxying through their own zone)", () => {
    const own = withEdge(checked("mismatch"), "ready", "verified", NOW)
    expect(own).toMatchObject({ verification: "active", verification_error: null })
  })

  it("names a stuck hostname, and keeps an active one while the API does not answer", () => {
    expect(withEdge(checked("match"), "failed", "verified", NOW).verification_error).toBe(
      "edge_failed"
    )
    const down = withEdge(checked("match"), "unavailable", "verified", NOW)
    expect(down).toMatchObject({ verification: "verified", verification_error: "edge_unavailable" })
    expect(withEdge(checked("match"), "unavailable", "active", NOW).verification).toBe("active")
  })

  it("keeps the proof's warnings on an active domain", () => {
    const lost = nextCheckState(
      state({ verification: "active", verified_at: NOW }),
      { txt: "missing", routing: "match" },
      NOW
    )
    expect(withEdge(lost, "ready", "active", NOW)).toMatchObject({
      verification: "active",
      verification_error: "txt_lost",
    })
  })

  it("leaves a domain that is not proved as it is", () => {
    const pending = nextCheckState(state(), { txt: "missing", routing: "missing" }, NOW)
    expect(withEdge(pending, "ready", "pending", NOW)).toEqual(pending)
  })
})

describe("the custom hostname kept in line with the domain", () => {
  it("makes one once the domain is proved, and says so for the undo", async () => {
    const client = fakeClient({ ensure: cf("pending", "initializing", "ch_9") })
    const sync = await syncEdge(client, row(), checked("match"), { now: NOW })

    expect(client.calls).toEqual([`ensure:${HOST}`])
    expect(sync.created).toBe("ch_9")
    expect(sync.columns).toEqual({
      edge_hostname_id: "ch_9",
      edge_status: "pending",
      edge_ssl_status: "initializing",
      edge_records: { items: [] },
    })
    expect(sync.outcome).toMatchObject({
      verification: "verified",
      verification_error: "edge_pending",
    })
  })

  it("reads the known one and goes active when Cloudflare is ready", async () => {
    const client = fakeClient({ get: cf("active", "active") })
    const known = row({ edge_hostname_id: "ch_1", edge_status: "pending", edge_ssl_status: "x" })
    const sync = await syncEdge(client, known, checked("match"), { now: NOW })

    expect(client.calls).toEqual(["get:ch_1"])
    expect(sync.created).toBeNull()
    expect(sync.outcome.verification).toBe("active")
  })

  it("restarts a stalled validation on a staff member's check", async () => {
    const client = fakeClient({ refresh: cf("pending", "pending_validation") })
    const stuck = row({ edge_hostname_id: "ch_1", edge_status: "moved", edge_ssl_status: "active" })
    await syncEdge(client, stuck, checked("match"), { manual: true, now: NOW })
    expect(client.calls).toEqual(["refresh:ch_1"])

    const ready = fakeClient({ get: cf("active", "active") })
    const fine = row({ edge_hostname_id: "ch_1", edge_status: "active", edge_ssl_status: "active" })
    await syncEdge(ready, fine, checked("match"), { manual: true, now: NOW })
    expect(ready.calls).toEqual(["get:ch_1"])
  })

  it("makes it again when Cloudflare no longer has it", async () => {
    const client = fakeClient({ get: null, ensure: cf("pending", null, "ch_2") })
    const known = row({
      edge_hostname_id: "ch_1",
      edge_status: "active",
      edge_ssl_status: "active",
    })
    const sync = await syncEdge(client, known, checked("match"), { now: NOW })
    expect(client.calls).toEqual(["get:ch_1", `ensure:${HOST}`])
    expect(sync.columns.edge_hostname_id).toBe("ch_2")
  })

  it("removes it when the domain is taken back, and throws when Cloudflare will not", async () => {
    const takenBack = nextCheckState(
      state({
        verification: "verified",
        verified_at: NOW,
        txt_lost_since: new Date(NOW.getTime() - 15 * 24 * 60 * MINUTE),
      }),
      { txt: "missing", routing: "missing" },
      NOW
    )
    expect(takenBack.verification).toBe("failed")
    const known = row({
      edge_hostname_id: "ch_1",
      edge_status: "active",
      edge_ssl_status: "active",
    })

    const client = fakeClient({})
    const sync = await syncEdge(client, known, takenBack, { now: NOW })
    expect(client.calls).toEqual(["remove:ch_1"])
    expect(sync.columns).toEqual(NO_EDGE)

    const down = fakeClient({ fail: new EdgeError("unreachable") })
    await expect(syncEdge(down, known, takenBack, { now: NOW })).rejects.toBeInstanceOf(EdgeError)
  })

  it("looks a proved domain's hostname up by name when no id is kept (an answer lost)", async () => {
    const takenBack = nextCheckState(
      state({
        verification: "verified",
        verified_at: NOW,
        txt_lost_since: new Date(NOW.getTime() - 15 * 24 * 60 * MINUTE),
      }),
      { txt: "missing", routing: "missing" },
      NOW
    )
    const client = fakeClient({})
    const sync = await syncEdge(client, row({ verification: "verified" }), takenBack, { now: NOW })
    expect(client.calls).toEqual([`removeHostname:${HOST}`])
    expect(sync.columns).toEqual(NO_EDGE)

    const never = fakeClient({})
    await removeEdge(never, row({ verification: "failed" }))
    expect(never.calls).toEqual([])
    await removeEdge(never, row({ verification: "active", edge_hostname_id: "ch_1" }))
    expect(never.calls).toEqual(["remove:ch_1"])
  })

  it("does not keep a domain active through an API down unless it was active before", () => {
    const fresh = withEdge(checked("match"), "unavailable", "verified", NOW)
    expect(fresh.verification).toBe("verified")
    expect(fresh.verification_error).toBe("edge_unavailable")
  })

  it("touches nothing for a domain never proved", async () => {
    const client = fakeClient({})
    const pending = nextCheckState(state(), { txt: "missing", routing: "missing" }, NOW)
    const sync = await syncEdge(client, row({ verification: "pending" }), pending, { now: NOW })
    expect(client.calls).toEqual([])
    expect(sync.outcome).toEqual(pending)
  })

  it("keeps what it knew when the API does not answer, and reports the code", async () => {
    const client = fakeClient({ fail: new EdgeError("unauthorized") })
    const known = row({
      verification: "active",
      edge_hostname_id: "ch_1",
      edge_status: "active",
      edge_ssl_status: "active",
    })
    const sync = await syncEdge(client, known, checked("match"), { now: NOW })
    expect(sync.outcome.verification).toBe("active")
    expect(sync.columns.edge_hostname_id).toBe("ch_1")
    expect(sync.error?.code).toBe("unauthorized")
  })
})

describe("off unless both Cloudflare variables are set", () => {
  it("has no client without the token and the zone", () => {
    expect(edgeEnabled({})).toBe(false)
    expect(edgeClient({ CP_CLOUDFLARE_API_TOKEN: "t".repeat(40) })).toBeNull()
    expect(edgeClient({ CP_CLOUDFLARE_ZONE_ID: "0".repeat(32) })).toBeNull()
    const both = { CP_CLOUDFLARE_API_TOKEN: "t".repeat(40), CP_CLOUDFLARE_ZONE_ID: "0".repeat(32) }
    expect(edgeEnabled(both)).toBe(true)
    expect(edgeClient(both)).not.toBeNull()
  })

  it("shows staff Cloudflare's state and, for an apex, the ownership TXT; never its id", () => {
    const base = {
      id: "tendm_1",
      kind: "custom" as const,
      is_primary: false,
      verification_token: "ab".repeat(16),
      verification_error: null,
      verified_at: NOW,
      txt_lost_since: null,
      last_checked_at: NOW,
      next_check_at: null,
      check_attempts: 1,
      created_at: NOW,
      edge_hostname_id: "ch_1",
      edge_status: "pending",
      edge_ssl_status: "pending_validation",
      edge_records: {
        items: [
          { purpose: "ownership" as const, name: "_cf-custom-hostname.x", value: "v" },
          { purpose: "certificate" as const, name: "_acme-challenge.x", value: "c" },
        ],
      },
    }
    const target = { cname: "edge.qticaret.net", addresses: [] }
    const sub = domainView({ ...base, hostname: HOST, verification: "verified" }, target)
    expect(sub.edge).toEqual({
      status: "pending",
      ssl_status: "pending_validation",
      state: "pending",
      records: [{ purpose: "certificate", name: "_acme-challenge.x", value: "c" }],
    })
    expect("edge_hostname_id" in sub).toBe(false)
    expect(sub.dns?.routing).toEqual({ type: "CNAME", name: HOST, values: ["edge.qticaret.net"] })

    const apex = domainView(
      { ...base, hostname: "oflazknife.com", verification: "verified" },
      target
    )
    expect(apex.edge?.records).toHaveLength(2)
    expect(apex.dns?.routing).toMatchObject({ type: "CNAME", apex: true })

    const off = domainView(
      { ...base, hostname: HOST, verification: "verified", ...NO_EDGE },
      target
    )
    expect(off.edge).toBeNull()
  })
})
