import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MAILBOX_PATHS } from "@qticaret/types/control-plane"
import type { MailboxView } from "@qticaret/types/control-plane"
import { DNS_FAKE_ENV } from "../../src/lib/domains/dns"
import { fakeMailboxProvider, resetMailboxSetup } from "../../src/lib/mailbox/env"
import { FAKE_MX_HOST } from "../../src/lib/mailbox/fake"
import { mailboxIn } from "../../src/workflows/modules"
import { mailShop, relayEnv } from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { ensureSigningKey, signedGet, signedPost } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { client, proved } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

relayEnv()
process.env["CP_MAILBOX_PROVIDER"] = "fake"

const mx: Record<string, { mx?: string[] }> = {}
const setMx = (domain: string, hosts: string[]) => {
  mx[domain] = { mx: hosts }
  process.env[DNS_FAKE_ENV] = JSON.stringify(mx)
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

/** Polls until `check` holds (a staff move syncs the mailboxes after its answer). */
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 50; tries += 1) {
    if (await check()) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error("never held")
}

/**
 * docs/27 M7, the security review's findings held over HTTP: a failed
 * make's mailbox is never left at the provider with no row (O1), turning
 * off deletes what the provider still holds, a suspended shop's mailboxes
 * stop and come back (O2), a place on a domain turned off is `not_enabled`
 * (D3).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member

    beforeAll(async () => {
      resetMailboxSetup()
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
    })

    const viewOf = async (shop: MailShop): Promise<MailboxView | null> => {
      const path = MAILBOX_PATHS.mailboxes
      const answer = await http.get(path, {
        ...anyStatus,
        headers: signedGet(path, shop.id, shop.signer),
      })
      return (answer.data as { mailboxes: MailboxView | null }).mailboxes
    }

    const changeAs = (shop: MailShop, body: unknown): Promise<Answer> => {
      const path = MAILBOX_PATHS.mailboxes
      const raw = JSON.stringify(body)
      return http.post(path, raw, {
        ...anyStatus,
        headers: signedPost(path, shop.id, shop.signer, raw),
      })
    }

    const enabledShop = async (mailboxes: number): Promise<MailShop> => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes })
      setMx(shop.domain, [FAKE_MX_HOST])
      expect((await changeAs(shop, { action: "enable" })).status).toBe(200)
      return shop
    }

    const rowsOf = (shop: MailShop) =>
      mailboxIn(getContainer()).listMailboxAccounts({ tenant_id: shop.id })

    it("O1: keeps a half-made mailbox the provider would not delete, and deletes it at the next change", async () => {
      const shop = await enabledShop(3)
      const fake = fakeMailboxProvider()
      const address = `yarim@${shop.domain}`
      // The make left the mailbox (its limit failed) and the provider will not take it back
      fake.mailboxes.set(address, fakeBox())
      fake.fail("createMailbox", "rejected")
      fake.fail("deleteMailbox", "unreachable")
      const failed = await changeAs(shop, {
        action: "create",
        local_part: "yarim",
        name: "",
        password: null,
      })
      expect(failed.status).toBe(502)
      const [row] = await rowsOf(shop)
      expect(row).toMatchObject({ local_part: "yarim", status: "orphan" })
      expect((await viewOf(shop))?.mailboxes).toEqual([
        expect.objectContaining({ address, status: "suspended" }),
      ])

      // The next make deletes it at the provider first, then its row
      const made = await changeAs(shop, {
        action: "create",
        local_part: "satis",
        name: "",
        password: null,
      })
      expect(made.status).toBe(200)
      expect(fake.mailboxes.has(address)).toBe(false)
      expect((await rowsOf(shop)).map((each) => each.local_part)).toEqual(["satis"])
    })

    it("O1: a make the provider refused outright deletes nothing there", async () => {
      const shop = await enabledShop(3)
      const fake = fakeMailboxProvider()
      const address = `var@${shop.domain}`
      // Someone else's mailbox at the provider: `exists` must never delete it
      fake.mailboxes.set(address, fakeBox())
      const taken = await changeAs(shop, {
        action: "create",
        local_part: "var",
        name: "",
        password: null,
      })
      expect(taken.status).not.toBe(200)
      expect(fake.mailboxes.has(address)).toBe(true)
      expect(await rowsOf(shop)).toEqual([])
      fake.mailboxes.delete(address)
    })

    it("O1: turning off deletes every mailbox the provider still holds on the domain", async () => {
      const shop = await enabledShop(1)
      const fake = fakeMailboxProvider()
      fake.mailboxes.set(`kalinti@${shop.domain}`, fakeBox())
      expect((await changeAs(shop, { action: "disable" })).status).toBe(200)
      expect([...fake.mailboxes.keys()].some((each) => each.endsWith(`@${shop.domain}`))).toBe(
        false
      )
      expect(fake.domains.has(shop.domain)).toBe(false)
    })

    it("O2: a suspended shop's mailboxes stop at the provider and come back on its return", async () => {
      const shop = await enabledShop(2)
      const fake = fakeMailboxProvider()
      const made = await changeAs(shop, {
        action: "create",
        local_part: "ahmet",
        name: "",
        password: null,
      })
      expect(made.status).toBe(200)
      const address = `ahmet@${shop.domain}`
      const reason = { reason: "Ödeme yapılmadı, deneme" }
      const suspended = await call.post(
        `/admin/cp/tenants/${shop.id}/suspend`,
        reason,
        owner,
        await proved(http, owner)
      )
      expect(suspended.status).toBe(200)
      await eventually(() => Promise.resolve(fake.mailboxes.get(address)?.active === false))
      await eventually(async () => (await rowsOf(shop))[0]?.status === "suspended")
      // A suspended shop changes nothing
      const [row] = await rowsOf(shop)
      expect((await changeAs(shop, { action: "delete", mailbox_id: String(row?.id) })).status).toBe(
        503
      )
      expect(fake.mailboxes.has(address)).toBe(true)

      const resumed = await call.post(
        `/admin/cp/tenants/${shop.id}/resume`,
        reason,
        owner,
        await proved(http, owner)
      )
      expect(resumed.status).toBe(200)
      await eventually(() => Promise.resolve(fake.mailboxes.get(address)?.active === true))
      await eventually(async () => (await rowsOf(shop))[0]?.status === "active")
    })

    it("D3: a place on a domain turned off meanwhile is `not_enabled`", async () => {
      const reservation = await mailboxIn(getContainer()).reserveMailbox({
        tenantId: "ten_none",
        domainId: "mbdom_none",
        domain: "yok.example",
        localPart: "ali",
        allowance: 3,
        quotaMb: 5120,
        sendsPerHour: 100,
        now: new Date(),
      })
      expect(reservation).toEqual({ kind: "not_enabled" })
    })
  },
})
