import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { clearInsightsCache } from "../../src/api/admin/dashboard/insights/read"
import { clearStockCache } from "../../src/api/admin/reports/stock/read"
import { turkishDay } from "../../src/lib/dashboard"
import { SEARCH_TERMS_MODULE } from "../../src/modules/search-terms"
import type SearchTermsModuleService from "../../src/modules/search-terms/service"
import { seedDemo } from "../../src/scripts/seed"
import { DEMO_SHIPPING_OPTIONS } from "../../src/scripts/seed/data"
import { advanceOrder } from "../../src/scripts/seed/orders/advance"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

interface Answer {
  insights: {
    key: string
    severity: string
    facts: Record<string, unknown>
    question_key: string
  }[]
  generated_at: string
}

async function firstId(container: MedusaContainer, entity: string, filters = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity, fields: ["id"], filters })
  return (data[0] as { id: string } | undefined)?.id ?? ""
}

/** The dashboard's insights (Öne çıkanlar): rules over the reports, no model, people only. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }

    const insights = () =>
      settle(http.get<Answer>("/admin/dashboard/insights", { headers: admin.headers }))

    beforeEach(async () => {
      clearInsightsCache()
      clearStockCache()
      admin = await createAdminUser(http, getContainer())
    })

    it("says nothing for a quiet shop, and refuses requests without a signed-in user", async () => {
      const answer = await insights()
      const anonymous = await settle(http.get("/admin/dashboard/insights"))
      const query = await settle(
        http.get("/admin/dashboard/insights?period=7d", { headers: admin.headers })
      )

      expect(answer.status).toBe(200)
      expect(answer.data.insights).toEqual([])
      expect(Number.isNaN(Date.parse(answer.data.generated_at))).toBe(false)
      expect(anonymous.status).toBe(401)
      expect(query.status).toBe(400)
    })

    it("names the searches that found nothing this week", async () => {
      const terms = getContainer().resolve<SearchTermsModuleService>(SEARCH_TERMS_MODULE)
      const day = turkishDay(new Date())
      for (const [term, found] of [
        ["şam çeliği", 0],
        ["şam çeliği", 0],
        ["şam çeliği", 0],
        ["kılıf", 0],
        ["kılıf", 0],
        ["bıçak", 4],
      ] as const) {
        await terms.record(day, term, found)
      }

      const answer = await insights()

      expect(answer.status).toBe(200)
      expect(answer.data.insights).toEqual([
        {
          key: "search_zero",
          severity: "info",
          facts: { zero_results: 5, share: 0.833, terms: ["şam çeliği", "kılıf"], days: 7 },
          question_key: "search_zero",
        },
      ])
    })

    it("reads a shop with orders through every part, naming no customer", async () => {
      const container = getContainer()
      const { regionId, salesChannelId } = await seedDemo(container)
      const option = await firstId(container, "shipping_option", {
        name: DEMO_SHIPPING_OPTIONS[0].name,
      })
      const variant = await firstId(container, "product_variant")
      for (let index = 0; index < 2; index++) {
        const orderId = await placeOrder(container, {
          regionId,
          salesChannelId,
          shippingOptionId: option,
          items: [{ variant_id: variant, quantity: 3 }],
          address: { first_name: "Ayşe", last_name: "Yılmaz", address_1: "Demo Sokak 1" },
          email: "ayse@example.com",
        })
        await advanceOrder(container, orderId, "delivered")
      }

      const answer = await insights()

      // Two orders this week and none before: too little to compare, and no part fails
      expect(answer.status).toBe(200)
      expect(Array.isArray(answer.data.insights)).toBe(true)
      const text = JSON.stringify(answer.data)
      expect(text).not.toContain("Ayşe")
      expect(text).not.toContain("Yılmaz")
      expect(text).not.toContain("ayse@example.com")
      expect(text).not.toContain("cus_")
    })
  },
})
