import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { adjust } from "../../src/lib/ai-credits/grant"
import { istanbulMonth } from "../../src/lib/ai-credits/period"
import { release, settle, spend } from "../../src/lib/ai-credits/spend"
import { adjustKey, istanbul, opId } from "../helpers/ai-credits"
import { aiShop } from "../helpers/ai-shops"
import { anyStatus, makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { auditRows, client } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

// The months as the routes see them (the real clock): last month holds the data
const monthShift = (period: string, by: number) => {
  const [year, month] = period.split("-").map(Number) as [number, number]
  const index = year * 12 + month - 1 + by
  return `${String(Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`
}
const THIS_MONTH = istanbulMonth(new Date())
const LAST_MONTH = monthShift(THIS_MONTH, -1)

interface Statement {
  period: string
  totals: Record<string, unknown>
  by_task: { task: string; credits: number }[]
  by_model: { service: string | null; model: string | null }[]
  moves: { kind: string; actor: string; actor_name: string | null }[]
  balance: { opening: { total: number }; closing: { total: number } }
}

/**
 * docs/23: the owner's AI usage statement for one shop and one month, its
 * CSV (an audited read) and the fleet's month: who may read them, what
 * they answer, which months they reach.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member
    let operator: Member

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      operator = await makeMember(http, getContainer(), "operator")
    })

    it("answers a shop's month: by task, by model, give-backs, moves with who, balances", async () => {
      const shop = await aiShop(http, getContainer(), owner, { monthly: 250 })
      const c = getContainer()
      const at = istanbul(`${LAST_MONTH}-10`, "12:00")
      const kept = opId()
      await spend(c, { tenantId: shop.id, operationId: kept, task: "seo_title", now: at })
      await settle(c, {
        tenantId: shop.id,
        operationId: kept,
        measures: {
          service: "deepseek",
          model: "deepseek-flash",
          inputTokens: 120,
          outputTokens: 30,
          estimatedCostMicros: 1_500,
        },
        now: at,
      })
      const failed = opId()
      await spend(c, { tenantId: shop.id, operationId: failed, task: "product_faq", now: at })
      await release(c, { tenantId: shop.id, operationId: failed, now: at })
      await adjust(c, {
        tenantId: shop.id,
        key: adjustKey(),
        amount: 40,
        bucket: "purchased",
        note: "Düzeltme",
        actor: owner.userId,
        now: new Date(at.getTime() + 60 * 60 * 1000),
      })

      const S = `/admin/cp/tenants/${shop.id}/ai-credits/statement`
      const read = await call.get(`${S}?period=${LAST_MONTH}`, owner)
      expect(read.status).toBe(200)
      const statement = read.data as unknown as Statement
      expect(statement).toMatchObject({
        period: LAST_MONTH,
        current: false,
        credit_value_micros: 10_000,
        totals: {
          operations: 2,
          released_operations: 1,
          credits_charged: { plan: 3, purchased: 0, total: 3 },
          credits_given_back: { plan: 2, purchased: 0, total: 2 },
          credits_net: { total: 1 },
          estimated_cost_micros: 1_500,
          sale_value_micros: 10_000,
          margin_micros: 8_500,
        },
        allowance: { granted_in_period: 250, allowance: 250, used: 1 },
        balance: { opening: { total: 0 }, closing: { plan: 249, purchased: 40, total: 289 } },
      })
      expect(statement.by_task).toEqual([
        expect.objectContaining({ task: "product_faq", credits: 0, released: 1 }),
        expect.objectContaining({ task: "seo_title", credits: 1, estimated_cost_micros: 1_500 }),
      ])
      expect(statement.by_model).toContainEqual(
        expect.objectContaining({ service: "deepseek", model: "deepseek-flash", input_tokens: 120 })
      )
      expect(
        statement.moves.map(({ kind, actor, actor_name }) => [kind, actor, actor_name])
      ).toEqual([
        ["grant_plan_monthly", "system", null],
        ["adjust", owner.userId, owner.email],
      ])
      // No provider key, prompt or answer has a field to be in
      expect(JSON.stringify(statement)).not.toMatch(/api_key|prompt|secret/i)

      // The current month by default; a month to come, too old, or not a month: refused
      expect((await call.get(S, owner)).data).toMatchObject({ period: THIS_MONTH, current: true })
      for (const period of [monthShift(THIS_MONTH, 1), monthShift(THIS_MONTH, -25), "2026-13"]) {
        expect((await call.get(`${S}?period=${period}`, owner)).status).toBe(400)
      }
      expect((await call.get(`${S}?period=${LAST_MONTH}&other=1`, owner)).status).toBe(400)
      // A shop that is not there
      expect(
        (await call.get("/admin/cp/tenants/ten_none/ai-credits/statement", owner)).status
      ).toBe(404)
    })

    it("exports the month as CSV and records the download", async () => {
      const shop = await aiShop(http, getContainer(), owner, { monthly: 100 })
      const at = istanbul(`${LAST_MONTH}-12`, "09:00")
      await spend(getContainer(), {
        tenantId: shop.id,
        operationId: opId(),
        task: "seo_title",
        now: at,
      })
      const E = `/admin/cp/tenants/${shop.id}/ai-credits/statement/export?period=${LAST_MONTH}`
      const file = await call.get(E, owner)
      expect(file.status).toBe(200)
      expect(String(file.headers["content-type"])).toContain("text/csv")
      expect(String(file.headers["content-disposition"])).toContain(`${LAST_MONTH}.csv`)
      const text = file.data as unknown as string
      expect(text).toContain("section,key,detail,operations")
      expect(text).toContain("task,seo_title,,1,1,1,")
      const audit = await auditRows(getContainer(), {
        action: "GET /admin/cp/tenants/:id/ai-credits/statement/export",
        resource_id: shop.id,
      })
      expect(audit).toEqual([
        expect.objectContaining({ kind: "sensitive_read", actor_id: owner.userId, outcome: 200 }),
      ])
    })

    it("answers every shop's month with the platform's totals, sorted and filtered", async () => {
      const shop = await aiShop(http, getContainer(), owner, { monthly: 10 })
      const at = istanbul(`${LAST_MONTH}-15`, "10:00")
      for (let each = 0; each < 9; each += 1) {
        await spend(getContainer(), {
          tenantId: shop.id,
          operationId: opId(),
          task: "seo_title",
          now: at,
        })
      }
      const U = "/admin/cp/ai/usage"
      const read = await call.get(`${U}?period=${LAST_MONTH}&limit=100`, owner)
      expect(read.status).toBe(200)
      const usage = read.data as {
        totals: { shops: number; credits_charged: number }
        shops: { tenant_id: string }[]
        count: number
        limit: number
      }
      expect(usage.totals.credits_charged).toBeGreaterThanOrEqual(9)
      expect(usage.shops.find((row) => row.tenant_id === shop.id)).toMatchObject({
        credits_charged: 9,
        allowance: 10,
        used_ratio: 0.9,
        over_80: true,
        last_activity_at: at.toISOString(),
      })
      const over = await call.get(`${U}?period=${LAST_MONTH}&filter=over_80&limit=100`, owner)
      expect((over.data as typeof usage).shops.map((row) => row.tenant_id)).toContain(shop.id)
      const sorted = await call.get(`${U}?period=${LAST_MONTH}&sort=name&order=asc`, owner)
      expect(sorted.status).toBe(200)
      for (const bad of ["sort=made_up", "filter=all", "limit=101", "order=up", "period=2026-1"]) {
        expect((await call.get(`${U}?${bad}`, owner)).status).toBe(400)
      }
    })

    it("lets the owner alone read them, and keeps the credit's value in the settings", async () => {
      const shop = await aiShop(http, getContainer(), owner)
      for (const path of [
        `/admin/cp/tenants/${shop.id}/ai-credits/statement`,
        `/admin/cp/tenants/${shop.id}/ai-credits/statement/export`,
        "/admin/cp/ai/usage",
      ]) {
        expect((await call.get(path, operator)).status).toBe(403)
        expect((await http.get(path, anyStatus)).status).toBe(401)
      }
      const settings = await call.get("/admin/cp/ai/settings", owner)
      expect(settings.data).toMatchObject({
        settings: { credit_value_micros: 10_000, default_monthly_allowance: 500 },
      })
    })
  },
})
