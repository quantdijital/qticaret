import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { AI_MODULE } from "../../src/modules/ai"
import type AiModuleService from "../../src/modules/ai/service"
import { AI_PLATFORM_CREDITS } from "../../src/modules/platform-settings/features"
import { createAdminUser } from "../helpers/admin"
import { aiProduct, askFor, pushPlan } from "../helpers/ai"
import { GATED_TITLE, availableStatus, chatAnswer, fakeAiGateway } from "../helpers/ai-gateway"
import { listen, managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

type Answer = Record<string, unknown>

const dayBack = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

/**
 * "Yapay zekâ kullanımı": the report of a period (owner and admin only,
 * staff named, never a cost), its file for the same roles, and the
 * low-credit warning told once per crossing however many charges and
 * wallet reads meet it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const ask = askFor(http)
    const gateway = fakeAiGateway()
    const ai = () => getContainer().resolve<AiModuleService>(AI_MODULE)
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    let url = ""

    managedForThisFile()

    beforeAll(async () => {
      url = await listen(gateway.server)
      process.env["CONTROL_PLANE_URL"] = url
    })

    afterAll(() => {
      gateway.server.close()
    })

    beforeEach(async () => {
      forgetProcessCaches()
      resetAiBreakers()
      process.env["CONTROL_PLANE_URL"] = url
      gateway.calls.length = 0
      gateway.state.answers = []
      gateway.state.statusAsks = 0
      gateway.state.status = availableStatus()
      owner = await createAdminUser(http, getContainer())
    })

    const report = (headers: Record<string, string>, query = "") =>
      settle(http.get<Answer>(`/admin/ai/usage/report${query}`, { headers }))
    const seoTitle = async () => ({
      task: "seo_title",
      entity_type: "product",
      entity_id: await aiProduct(getContainer()),
    })

    it("shows the report to the owner and admin only, over a bounded period", async () => {
      const read = await report(owner.headers)
      expect(read.status).toBe(200)
      expect(Object.keys(read.data).sort()).toEqual(
        ["days", "from", "funding", "period", "requesters", "tasks", "to", "totals"].sort()
      )
      expect(read.data["period"]).toBe("this_month")
      const admin = await createAdminUser(http, getContainer(), "admin")
      expect((await report(admin.headers, "?period=last_7_days")).status).toBe(200)
      for (const role of ["operations", "readonly"] as const) {
        const other = await createAdminUser(http, getContainer(), role)
        expect((await report(other.headers)).status).toBe(403)
        const file = await settle(
          http.post(
            "/admin/async-jobs",
            { type: "ai_usage.export", input: { period: "this_month" } },
            { headers: other.headers }
          )
        )
        expect(file.status).toBe(403)
      }
      for (const query of [
        "?period=custom",
        `?period=custom&from=${dayBack(1)}&to=${dayBack(3)}`,
        `?period=custom&from=${dayBack(420)}&to=${dayBack(1)}`,
        `?period=this_month&from=${dayBack(2)}`,
        "?period=forever",
        "?cost=1",
      ]) {
        expect([query, (await report(owner.headers, query)).status]).toEqual([query, 400])
      }
      const custom = await report(
        owner.headers,
        `?period=custom&from=${dayBack(3)}&to=${dayBack(1)}`
      )
      expect([custom.status, custom.data["from"], custom.data["to"]]).toEqual([
        200,
        dayBack(3),
        dayBack(1),
      ])
      const queued = await settle(
        http.post(
          "/admin/async-jobs",
          { type: "ai_usage.export", input: { period: "this_month", format: "csv" } },
          { headers: owner.headers }
        )
      )
      expect([200, 201, 202]).toContain(queued.status)
    })

    it("counts calls on credits by task and by staff member, named, never a cost", async () => {
      await pushPlan(http, true, {}, { [AI_PLATFORM_CREDITS]: true })
      gateway.state.answers = [chatAnswer(GATED_TITLE, 2)]
      expect((await ask(owner.headers, await seoTitle())).status).toBe(201)

      const read = await report(owner.headers)
      expect(read.status).toBe(200)
      expect(read.data["totals"]).toMatchObject({ calls: 1, succeeded: 1, credits: 2 })
      expect(read.data["tasks"]).toEqual([expect.objectContaining({ id: "seo_title", credits: 2 })])
      const requesters = read.data["requesters"] as Record<string, unknown>[]
      expect(requesters).toEqual([
        expect.objectContaining({ id: owner.userId, kind: "staff", calls: 1, credits: 2 }),
      ])
      expect(typeof requesters[0]?.["name"]).toBe("string")
      expect(JSON.stringify(read.data)).not.toMatch(/cost|micros|margin/i)
      // The month's card on the same call: credits, and no estimated cost of the platform's service
      const usage = await settle(http.get<Answer>("/admin/ai/usage", { headers: owner.headers }))
      expect(JSON.stringify(usage.data["services"])).not.toMatch(/"estimated_cost_micros":\{"/)
    })

    it("warns once for a crossing, however many charges and reads meet it", async () => {
      await pushPlan(http, true, {}, { [AI_PLATFORM_CREDITS]: true })
      // 40 left of no stated grant: under the floor of 50 from the first charge on
      gateway.state.answers = [chatAnswer(GATED_TITLE, 1), chatAnswer(GATED_TITLE, 1)]
      expect((await ask(owner.headers, await seoTitle())).status).toBe(201)
      expect((await settle(http.get("/admin/ai/credits", { headers: owner.headers }))).status).toBe(
        200
      )
      expect((await ask(owner.headers, await seoTitle())).status).toBe(201)
      expect((await settle(http.get("/admin/ai/credits", { headers: owner.headers }))).status).toBe(
        200
      )
      // Neither the charge's check nor the read's is awaited: wait for the bell, then a beat more
      const rung = () =>
        getContainer()
          .resolve(Modules.NOTIFICATION)
          .listNotifications({ trigger_type: "ai.credits_low" })
      for (let attempt = 0; attempt < 40 && (await rung()).length === 0; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      await new Promise((resolve) => setTimeout(resolve, 750))

      const alerts = await ai().listAiCreditAlerts({})
      expect(alerts.map((row) => [row.period, row.level, row.crossings])).toEqual([
        ["2026-12-01", "low", 1],
      ])
      expect(await rung()).toHaveLength(1)
    })

    it("raises a level once when two charges cross together, and again only after a top-up", async () => {
      const both = await Promise.all([
        ai().raiseCreditAlert("2027-01-01", "low", 40),
        ai().raiseCreditAlert("2027-01-01", "low", 39),
      ])
      expect(both.filter((crossing) => crossing !== null)).toEqual([1])
      expect(await ai().raiseCreditAlert("2027-01-01", "low", 38)).toBeNull()
      // A moved threshold, the balance the same: the level stays, nothing tells again
      await ai().settleCreditAlert("2027-01-01", "ok", 38)
      expect(await ai().raiseCreditAlert("2027-01-01", "low", 38)).toBeNull()
      // A top-up: lowered, the next fall tells
      await ai().settleCreditAlert("2027-01-01", "ok", 538)
      expect(await ai().raiseCreditAlert("2027-01-01", "low", 30)).toBe(2)
      expect(await ai().raiseCreditAlert("2027-01-01", "empty", 0)).toBe(3)
      await ai().settleCreditAlert("2027-01-01", "low", 20)
      expect(await ai().raiseCreditAlert("2027-01-01", "low", 20)).toBeNull()
      const [row] = await ai().listAiCreditAlerts({ period: "2027-01-01" })
      expect([row?.level, row?.credits_left]).toEqual(["low", 20])
      // Another period starts afresh
      expect(await ai().raiseCreditAlert("2027-02-01", "low", 40)).toBe(1)
    })
  },
})
