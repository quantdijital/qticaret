import { createFakeMailboxProvider } from "../fake"
import type { FakeMailboxProvider } from "../fake"
import type { MailboxSetup } from "../env"
import { clearLeftoverMailboxes, takeBackFailedMake } from "../leftovers"
import { mailDomainLockKey, mailboxSyncLockKey, withMailDomainLock } from "../lock"
import { syncAllMailboxes, syncMailboxesToTenant } from "../tenant-sync"

/**
 * The M7 security review's fixes apart from the database (docs/27 M7):
 * a failed make's mailbox is deleted at the provider before its row goes
 * (O1); a shop's mailboxes follow its status (O2); turning mailboxes and
 * forwarding on wait for each other (D6).
 */

interface Row {
  id: string
  tenant_id: string
  domain: string
  local_part: string
  status: "creating" | "active" | "suspended" | "orphan"
  suspended_reason: "tenant" | "over_quota" | "staff" | null
  created_at: Date
}

const rows = new Map<string, Row>()
const mockTenantOf = jest.fn()
const mockAllowance = jest.fn()
// Runs just before a conditional write: a test changes a row there (an owner's delete in between)
const mockBeforeWrite = jest.fn()

jest.mock("../quota", () => ({
  mailboxAllowance: () => Promise.resolve(mockAllowance()),
}))

jest.mock("../../../workflows/modules", () => ({
  tenantsIn: () => ({ tenantOf: mockTenantOf }),
  mailboxIn: () => ({
    leftoverMailboxes: ({ tenantId }: { tenantId: string }) =>
      Promise.resolve(
        [...rows.values()].filter(
          (row) =>
            row.tenant_id === tenantId && (row.status === "orphan" || row.status === "creating")
        )
      ),
    listMailboxAccounts: (filter: Partial<Row>) =>
      Promise.resolve(
        [...rows.values()]
          .filter((row) =>
            Object.entries(filter).every(([key, value]) => row[key as keyof Row] === value)
          )
          .map((row) => ({ ...row }))
      ),
    tenantsWithMailboxes: () =>
      Promise.resolve([...new Set([...rows.values()].map((row) => row.tenant_id))]),
    updateMailboxAccounts: (
      input: ({ id: string } & Partial<Row>) | { selector: Partial<Row>; data: Partial<Row> }
    ) => {
      if ("selector" in input) {
        // Review O-4: written only while the row still matches what was read
        const hit = [...rows.values()].filter((row) =>
          Object.entries(input.selector).every(([key, value]) => row[key as keyof Row] === value)
        )
        mockBeforeWrite(hit)
        const still = hit.filter((row) =>
          Object.entries(input.selector).every(([key, value]) => row[key as keyof Row] === value)
        )
        still.forEach((row) => Object.assign(row, input.data))
        return Promise.resolve(still)
      }
      const { id, ...change } = input
      const row = rows.get(id)
      if (row) {
        Object.assign(row, change)
      }
      return Promise.resolve()
    },
    deleteMailboxAccounts: (id: string) => {
      rows.delete(id)
      return Promise.resolve()
    },
  }),
}))

const DOMAIN = "magaza.example"
const warn = jest.fn()
const info = jest.fn()
const lockKeys: string[] = []
// The logger and, for `withMailboxSyncLock`, the connection (one transaction, its advisory lock)
const container = {
  resolve: (() => ({
    warn,
    error: warn,
    info,
    transaction: (
      work: (trx: { raw: (sql: string, keys: string[]) => Promise<void> }) => unknown
    ) =>
      work({
        raw: (_sql, keys) => {
          lockKeys.push(...keys)
          return Promise.resolve()
        },
      }),
  })) as never,
}

const fakeBox = () => ({
  name: "",
  quotaMb: 5120,
  sendsPerHour: 100,
  active: true,
  passwordLength: 20,
  passwordChanges: 0,
  usedBytes: 0,
})

let sequence = 0
const row = (
  id: string,
  localPart: string,
  status: Row["status"],
  tenant = "ten_1",
  reason: Row["suspended_reason"] = status === "suspended" ? "tenant" : null
): Row => {
  sequence += 1
  const made: Row = {
    id,
    tenant_id: tenant,
    domain: DOMAIN,
    local_part: localPart,
    status,
    suspended_reason: reason,
    created_at: new Date(Date.UTC(2026, 10, 1, 0, sequence)),
  }
  rows.set(id, made)
  return made
}

let provider: FakeMailboxProvider
const setupOf = (): MailboxSetup => ({ provider }) as unknown as MailboxSetup

beforeEach(() => {
  rows.clear()
  warn.mockReset()
  info.mockReset()
  mockBeforeWrite.mockReset()
  lockKeys.length = 0
  mockTenantOf.mockReset()
  mockAllowance.mockReset()
  mockAllowance.mockReturnValue(100)
  provider = createFakeMailboxProvider()
})

describe("a failed make's leftovers (review O1)", () => {
  it("deletes each at the provider first, then its row; one the provider keeps stays `orphan`", async () => {
    row("mbx_1", "eski", "creating")
    row("mbx_2", "yetim", "orphan")
    row("mbx_3", "inat", "creating")
    provider.mailboxes.set(`eski@${DOMAIN}`, fakeBox())
    provider.mailboxes.set(`yetim@${DOMAIN}`, fakeBox())
    provider.mailboxes.set(`inat@${DOMAIN}`, fakeBox())
    // The third delete fails: the fake fails the next call only, so fail it on its turn
    const remove = provider.deleteMailbox.bind(provider)
    provider.deleteMailbox = (address) => {
      if (address.startsWith("inat@")) {
        return Promise.reject(new Error("mailbox_provider.unreachable"))
      }
      return remove(address)
    }
    expect(await clearLeftoverMailboxes(container, provider, "ten_1")).toEqual({
      cleared: 2,
      kept: 1,
    })
    expect([...rows.values()]).toEqual([expect.objectContaining({ id: "mbx_3", status: "orphan" })])
    expect([...provider.mailboxes.keys()]).toEqual([`inat@${DOMAIN}`])
  })

  it("takes a half-made mailbox back at the provider, or leaves its row `orphan`", async () => {
    row("mbx_1", "yarim", "creating")
    const address = `yarim@${DOMAIN}`
    provider.mailboxes.set(address, fakeBox())
    expect(
      await takeBackFailedMake(container, provider, { id: "mbx_1", address }, "rejected")
    ).toBe("deleted")
    expect(provider.mailboxes.has(address)).toBe(false)

    provider.mailboxes.set(address, fakeBox())
    provider.fail("deleteMailbox")
    expect(await takeBackFailedMake(container, provider, { id: "mbx_1", address }, null)).toBe(
      "orphan"
    )
    expect(rows.get("mbx_1")?.status).toBe("orphan")
  })

  it("deletes nothing when the provider refused the make itself (`exists` is someone else's)", async () => {
    const address = `var@${DOMAIN}`
    provider.mailboxes.set(address, fakeBox())
    for (const code of ["exists", "weak_password", "not_found"]) {
      expect(await takeBackFailedMake(container, provider, { id: "mbx_1", address }, code)).toBe(
        "none"
      )
    }
    expect(provider.mailboxes.has(address)).toBe(true)
  })
})

describe("a shop's mailboxes follow its status (review O2)", () => {
  it("stops them when the shop is suspended, closing or closed, mail still received", async () => {
    for (const status of ["suspended", "closing", "closed"]) {
      rows.clear()
      row("mbx_1", "ahmet", "active")
      provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
      mockTenantOf.mockResolvedValue({ status })
      expect(await syncMailboxesToTenant(container, "ten_1", setupOf())).toEqual({
        changed: 1,
        failed: 0,
      })
      expect(provider.mailboxes.get(`ahmet@${DOMAIN}`)?.active).toBe(false)
      expect(rows.get("mbx_1")?.status).toBe("suspended")
    }
  })

  it("lets them work again once the shop is served; an orphan is never woken", async () => {
    row("mbx_1", "ahmet", "suspended")
    row("mbx_2", "yetim", "orphan")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, { ...fakeBox(), active: false })
    provider.mailboxes.set(`yetim@${DOMAIN}`, { ...fakeBox(), active: false })
    mockTenantOf.mockResolvedValue({ status: "restricted" })
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(provider.mailboxes.get(`ahmet@${DOMAIN}`)?.active).toBe(true)
    expect(rows.get("mbx_1")?.status).toBe("active")
    expect(provider.mailboxes.get(`yetim@${DOMAIN}`)?.active).toBe(false)
  })

  it("keeps the row as it was when the provider fails, logging no address", async () => {
    row("mbx_1", "ahmet", "active")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    provider.fail("setActive")
    mockTenantOf.mockResolvedValue({ status: "suspended" })
    expect(await syncMailboxesToTenant(container, "ten_1", setupOf())).toEqual({
      changed: 0,
      failed: 1,
    })
    expect(rows.get("mbx_1")?.status).toBe("active")
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ahmet")
  })

  it("does nothing without a provider or a shop; the job passes over every shop", async () => {
    row("mbx_1", "ahmet", "active")
    expect(await syncMailboxesToTenant(container, "ten_1", null)).toEqual({ changed: 0, failed: 0 })
    mockTenantOf.mockRejectedValue(new Error("not found"))
    expect(await syncMailboxesToTenant(container, "ten_1", setupOf())).toEqual({
      changed: 0,
      failed: 0,
    })
    row("mbx_2", "ayse", "active", "ten_2")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    provider.mailboxes.set(`ayse@${DOMAIN}`, fakeBox())
    mockTenantOf.mockResolvedValue({ status: "suspended" })
    expect(await syncAllMailboxes(container, setupOf())).toEqual({ changed: 2, failed: 0 })
  })
})

describe("mailboxes past the allowance (docs/27 M7 kalan 7 and 8)", () => {
  const boxes = (...names: string[]) => {
    for (const name of names) {
      provider.mailboxes.set(`${name}@${DOMAIN}`, fakeBox())
    }
  }

  it("stops the newest past it, never deletes; a new payment lets them work again", async () => {
    row("mbx_1", "eski", "active")
    row("mbx_2", "orta", "active")
    row("mbx_3", "yeni", "active")
    boxes("eski", "orta", "yeni")
    mockTenantOf.mockResolvedValue({ status: "active" })
    mockAllowance.mockReturnValue(1)
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect([...rows.values()].map((r) => [r.id, r.status, r.suspended_reason])).toEqual([
      ["mbx_1", "active", null],
      ["mbx_2", "suspended", "over_quota"],
      ["mbx_3", "suspended", "over_quota"],
    ])
    expect(provider.mailboxes.get(`yeni@${DOMAIN}`)?.active).toBe(false)
    expect(provider.mailboxes.size).toBe(3)

    mockAllowance.mockReturnValue(2)
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(rows.get("mbx_2")).toMatchObject({ status: "active", suspended_reason: null })
    expect(provider.mailboxes.get(`orta@${DOMAIN}`)?.active).toBe(true)
    expect(rows.get("mbx_3")).toMatchObject({ status: "suspended", suspended_reason: "over_quota" })
  })

  it("a reopened shop lets only its own suspension go, not the allowance's or staff's", async () => {
    row("mbx_1", "eski", "suspended", "ten_1", "tenant")
    row("mbx_2", "personel", "suspended", "ten_1", "staff")
    row("mbx_3", "yeni", "suspended", "ten_1", "tenant")
    for (const name of ["eski", "personel", "yeni"]) {
      provider.mailboxes.set(`${name}@${DOMAIN}`, { ...fakeBox(), active: false })
    }
    // The paid request was cancelled while the shop was suspended: two places left
    mockAllowance.mockReturnValue(2)
    mockTenantOf.mockResolvedValue({ status: "active" })
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(rows.get("mbx_1")).toMatchObject({ status: "active", suspended_reason: null })
    expect(rows.get("mbx_2")).toMatchObject({ status: "suspended", suspended_reason: "staff" })
    expect(rows.get("mbx_3")).toMatchObject({ status: "suspended", suspended_reason: "over_quota" })
    expect(provider.mailboxes.get(`yeni@${DOMAIN}`)?.active).toBe(false)
  })

  it("while the shop is not served, one within the allowance again waits for the shop", async () => {
    row("mbx_1", "eski", "suspended", "ten_1", "over_quota")
    provider.mailboxes.set(`eski@${DOMAIN}`, { ...fakeBox(), active: false })
    mockTenantOf.mockResolvedValue({ status: "suspended" })
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(rows.get("mbx_1")).toMatchObject({ status: "suspended", suspended_reason: "tenant" })
    expect(provider.mailboxes.get(`eski@${DOMAIN}`)?.active).toBe(false)
  })
})

describe("one fit at a time, written only as read (PR #582 review O-4, D-5)", () => {
  it("fits under the shop's own sync lock, never the mail-domain one", async () => {
    row("mbx_1", "ahmet", "active")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    mockTenantOf.mockResolvedValue({ status: "suspended" })
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(lockKeys).toEqual([mailboxSyncLockKey("ten_1")])
    expect(mailboxSyncLockKey("ten_1")).toBe("mailbox-sync:ten_1")
  })

  it("leaves a row another change moved in between, and counts it as raced", async () => {
    row("mbx_1", "ahmet", "active")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    mockTenantOf.mockResolvedValue({ status: "suspended" })
    mockBeforeWrite.mockImplementation((hit: Row[]) => {
      // The owner's delete got there first
      hit.forEach((one) => Object.assign(one, { status: "orphan" }))
    })
    expect(await syncMailboxesToTenant(container, "ten_1", setupOf())).toEqual({
      changed: 0,
      failed: 0,
    })
    expect(rows.get("mbx_1")?.status).toBe("orphan")
    expect(info.mock.calls.join(" ")).toContain('"raced":1')
  })

  it("the job stops a suspended mailbox again at the provider when it is on there", async () => {
    row("mbx_1", "ahmet", "suspended", "ten_1", "staff")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    mockTenantOf.mockResolvedValue({ status: "active" })
    await syncMailboxesToTenant(container, "ten_1", setupOf())
    expect(provider.mailboxes.get(`ahmet@${DOMAIN}`)?.active).toBe(true)
    await syncAllMailboxes(container, setupOf())
    expect(provider.mailboxes.get(`ahmet@${DOMAIN}`)?.active).toBe(false)
    expect(rows.get("mbx_1")).toMatchObject({ status: "suspended", suspended_reason: "staff" })
  })

  it("logs the shop, the counts and the cause of a change, never an address", async () => {
    row("mbx_1", "ahmet", "active")
    row("mbx_2", "ayse", "active")
    provider.mailboxes.set(`ahmet@${DOMAIN}`, fakeBox())
    provider.mailboxes.set(`ayse@${DOMAIN}`, fakeBox())
    mockTenantOf.mockResolvedValue({ status: "active" })
    mockAllowance.mockReturnValue(1)
    await syncAllMailboxes(container, setupOf())
    const line = (info.mock.calls as unknown[][]).map((call) => String(call[0])).join("\n")
    expect(line).toContain("cp.mailbox_sync_changed")
    expect(line).toContain('"tenant_id":"ten_1"')
    expect(line).toContain('"cause":"job"')
    expect(line).toContain('"suspended":1')
    expect(line).not.toContain("ayse")
    expect(line).not.toContain(DOMAIN)
  })
})

describe("the mail domain lock (review D6)", () => {
  it("runs the change inside one transaction holding the shop's advisory lock", async () => {
    const raw = jest.fn().mockResolvedValue(undefined)
    const order: string[] = []
    const pg = {
      transaction: async (work: (trx: { raw: typeof raw }) => Promise<unknown>) => {
        order.push("begin")
        const out = await work({ raw })
        order.push("commit")
        return out
      },
    }
    const scope = { resolve: (() => pg) as never }
    const out = await withMailDomainLock(scope, "ten_1", () => {
      order.push("run")
      return Promise.resolve(7)
    })
    expect(out).toBe(7)
    expect(order).toEqual(["begin", "run", "commit"])
    expect(raw).toHaveBeenCalledWith("SELECT pg_advisory_xact_lock(hashtext(?))", [
      mailDomainLockKey("ten_1"),
    ])
    expect(mailDomainLockKey("ten_1")).toBe("mail-domain:ten_1")
  })
})
