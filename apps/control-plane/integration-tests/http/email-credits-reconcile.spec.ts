import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_CREDITS_PATHS } from "@qticaret/types/control-plane"
import { istanbulMonthStart } from "../../src/lib/ai-credits/period"
import { chargeMarketing } from "../../src/lib/email-credits/credits"
import { reconcileEmailCredits } from "../../src/lib/email-credits/reconcile"
import { aiCreditsIn, emailSendingIn } from "../../src/workflows/modules"
import { ensureSigningKey, signedGet } from "../helpers/fleet"
import { mail, mailShop, relayEnv, sendAs } from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { anyStatus, makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { auditRows } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

relayEnv()

/**
 * docs/27 M2: the e-mail credits' daily reconcile against the relay's
 * records. A charge whose claim SES refused (marked failed) comes back,
 * once, audited; a claim missing or left in flight keeps its charge (it
 * may have gone); a marketing message SES took with no credit taken is
 * charged; the module's statements are conditional, so a second run
 * changes nothing.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Member

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
    })

    const planBalance = async (shop: MailShop): Promise<number> => {
      const path = EMAIL_CREDITS_PATHS.credits
      const answer = await http.get(path, {
        ...anyStatus,
        headers: signedGet(path, shop.id, shop.signer),
      })
      return (answer.data as { plan_balance: number }).plan_balance
    }

    /** A charge taken and its claim left as the relay would after `state`. */
    const leftover = async (
      shop: MailShop,
      key: string,
      state: "failed" | "in_flight" | "missing",
      at: Date
    ) => {
      const container = getContainer()
      expect((await chargeMarketing(container, shop.id, key, at)).kind).toBe("charged")
      if (state === "missing") {
        return
      }
      const sending = emailSendingIn(container)
      const claim = await sending.claimMessage({
        tenantId: shop.id,
        key,
        stream: "marketing",
        now: at,
      })
      expect(claim.kind).toBe("claimed")
      if (claim.kind === "claimed" && state === "failed") {
        await sending.failMessage(claim.id)
      }
    }

    it("gives back a charge SES refused, once, audited; keeps the uncertain ones", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 5 })
      // Every charge in one Istanbul month (the wallet's): in the month's first 70 minutes
      // "70 minutes ago" would be last month's, so the run moves a little ahead instead
      const now = new Date()
      const monthStart = istanbulMonthStart(now).getTime()
      const earlier = new Date(Math.max(now.getTime() - 70 * 60 * 1000, monthStart + 1000))
      const runAt = () => new Date(Math.max(Date.now(), earlier.getTime() + 70 * 60 * 1000))
      await leftover(shop, `campaign:${shop.id}:failed`, "failed", now)
      await leftover(shop, `campaign:${shop.id}:missing`, "missing", earlier)
      await leftover(shop, `campaign:${shop.id}:flight`, "in_flight", earlier)
      expect(await planBalance(shop)).toBe(2)

      const run = await reconcileEmailCredits(getContainer(), runAt())
      expect(run.refunded).toBeGreaterThanOrEqual(1)
      expect(run.uncertain).toBeGreaterThanOrEqual(2)
      expect(await planBalance(shop)).toBe(3)
      const again = await reconcileEmailCredits(getContainer(), runAt())
      expect(again.refunded).toBe(0)
      expect(await planBalance(shop)).toBe(3)

      const audit = await auditRows(getContainer(), {
        action: "email_credit.reconcile",
        resource_id: shop.id,
      })
      expect(audit).toHaveLength(1)
      expect(await aiCreditsIn(getContainer()).emailWalletMismatches()).not.toContainEqual(
        expect.objectContaining({ tenant_id: shop.id })
      )
    })

    it("does not give back a refused send's credit once the shop's retry took the key", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 5 })
      const key = `campaign:${shop.id}:retried`
      await leftover(shop, key, "failed", new Date())
      // The retry lets the failed claim go and finds its credit taken
      const body = mail(shop, {
        stream: "marketing",
        from: { email: `kampanya@news.${shop.domain}`, name: "M" },
        idempotency_key: key,
      })
      expect((await sendAs(http, shop, body)).status).toBe(200)
      expect(await planBalance(shop)).toBe(4)
      await reconcileEmailCredits(getContainer(), new Date())
      expect(await planBalance(shop)).toBe(4)
    })

    it("charges a marketing message SES took with no credit taken", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 5 })
      const container = getContainer()
      // The wallet exists from an earlier charge; this message's credit was never taken
      await leftover(shop, `campaign:${shop.id}:first`, "missing", new Date())
      const sending = emailSendingIn(container)
      const claim = await sending.claimMessage({
        tenantId: shop.id,
        key: `campaign:${shop.id}:unbilled`,
        stream: "marketing",
        now: new Date(Date.now() + 1000),
      })
      if (claim.kind !== "claimed") {
        throw new Error("not claimed")
      }
      await sending.settleMessage(claim.id, "ses-unbilled-1")
      expect(await planBalance(shop)).toBe(4)
      const run = await reconcileEmailCredits(container, new Date(Date.now() + 2000))
      expect(run.charged).toBeGreaterThanOrEqual(1)
      expect(await planBalance(shop)).toBe(3)
      await reconcileEmailCredits(container, new Date(Date.now() + 3000))
      expect(await planBalance(shop)).toBe(3)
    })
  },
})
