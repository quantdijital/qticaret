import { createFakeMailboxProvider } from "../fake"
import type { FakeMailboxProvider } from "../fake"
import type { MailboxSetup } from "../env"
import { clearLeftoverMailboxes, takeBackFailedMake } from "../leftovers"
import { mailDomainLockKey, withMailDomainLock } from "../lock"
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
}

const rows = new Map<string, Row>()
const mockTenantOf = jest.fn()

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
    listMailboxAccounts: (filter: { tenant_id: string; status: Row["status"] }) =>
      Promise.resolve(
        [...rows.values()].filter(
          (row) => row.tenant_id === filter.tenant_id && row.status === filter.status
        )
      ),
    tenantsWithMailboxes: () =>
      Promise.resolve([...new Set([...rows.values()].map((row) => row.tenant_id))]),
    updateMailboxAccounts: ({ id, status }: { id: string; status: Row["status"] }) => {
      const row = rows.get(id)
      if (row) {
        row.status = status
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
const container = { resolve: (() => ({ warn, error: warn, info: warn })) as never }

const fakeBox = () => ({
  name: "",
  quotaMb: 5120,
  sendsPerHour: 100,
  active: true,
  passwordLength: 20,
  passwordChanges: 0,
  usedBytes: 0,
})

const row = (id: string, localPart: string, status: Row["status"], tenant = "ten_1"): Row => {
  const made = { id, tenant_id: tenant, domain: DOMAIN, local_part: localPart, status }
  rows.set(id, made)
  return made
}

let provider: FakeMailboxProvider
const setupOf = (): MailboxSetup => ({ provider }) as unknown as MailboxSetup

beforeEach(() => {
  rows.clear()
  warn.mockReset()
  mockTenantOf.mockReset()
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
