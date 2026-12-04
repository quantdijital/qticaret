import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeToolConnector } from "../../src/lib/ai/connectors/fake-tools"
import type { ConverseRequest, ConverseResult } from "../../src/lib/ai/connectors/types"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { createAdminUser } from "../helpers/admin"
import { connectFake, pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { loadTrAddressFixture } from "../helpers/tr-address"
import { stockShop, stockedProduct } from "../helpers/stock"

jest.setTimeout(120 * 1000)

interface Turn {
  conversation_id: string
  messages: { role: string; text: string }[]
}

type Step = (request: ConverseRequest) => ConverseResult

const USAGE = { inputTokens: 10, outputTokens: 5 }
const ADDRESS = {
  first_name: "Ayşe",
  last_name: "Yılmaz",
  address_1: "Demo Sokak 1",
  province: "İstanbul",
  city: "Kadıköy",
  phone: "05321112233",
}
// A province with fewer orders than the tool names (MIN_NAMED_ORDERS): its name stays out
const FEW_ADDRESS = { ...ADDRESS, province: "Ankara", city: "Çankaya" }

/**
 * adr/0093 Ek 2026-12-07: the second set of read tools end to end on the
 * fake service (each answer scripted), through the side assistant, which
 * runs the chat's very tools: orders by province, waiting shipments and
 * return requests read real orders, and the service sees provinces,
 * numbers and order numbers, never a buyer's name, e-mail, phone, street
 * or district. A read-only member is not offered the carts left behind.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const key = `test-key-${fakeSecret()}`
    let owner: { headers: Record<string, string>; userId: string }
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const turn = (headers: Record<string, string>, body: Record<string, unknown>) =>
      settle(http.post<Turn>("/admin/ai/assistant/turns", body, { headers }))

    function script(steps: Step[]): ConverseRequest[] {
      const requests: ConverseRequest[] = []
      let index = 0
      jest.spyOn(fakeToolConnector, "converse").mockImplementation((request) => {
        requests.push(request)
        const step = steps[index]
        index += 1
        return Promise.resolve(
          step === undefined ? { text: "Tamam.", usage: USAGE } : step(request)
        )
      })
      return requests
    }

    const toolResult = (request: ConverseRequest | undefined, name: string) =>
      request?.messages.find((each) => each.role === "tool" && each.content.includes(name))
        ?.content ?? ""

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("reads provinces, waiting shipments and returns without a buyer's data", async () => {
      const shop = await stockShop(getContainer())
      const { variantId } = await stockedProduct(getContainer(), shop, "okuma-kupa", 50)
      // The provinces and districts the checkout's address check knows (CI's table is empty)
      await loadTrAddressFixture(getContainer())
      for (const address of [ADDRESS, ADDRESS, ADDRESS, FEW_ADDRESS, FEW_ADDRESS]) {
        await placeOrder(getContainer(), {
          ...shop,
          items: [{ variant_id: variantId, quantity: 1 }],
          email: "ayse@example.com",
          address,
        })
      }
      const requests = script([
        () => ({
          toolCalls: [
            { id: "c1", name: "orders_by_province", arguments: '{"period":"7d"}' },
            { id: "c2", name: "shipping_delays", arguments: "{}" },
            { id: "c3", name: "returns_report", arguments: '{"period":"30d"}' },
          ],
          usage: USAGE,
        }),
        () => ({ text: "Son 7 günde siparişlerin çoğu İstanbul'a gitti.", usage: USAGE }),
      ])

      const answer = await turn(owner.headers, { message: "siparişler hangi illere gidiyor" })

      expect(answer.status).toBe(200)
      expect(requests).toHaveLength(2)
      const provinces = toolResult(requests[1], "orders_by_province")
      // Five orders in all; İstanbul (3) is named, Ankara (2) goes as the mask only
      expect(provinces).toMatch(/"orders":5/)
      expect(provinces).toContain("İstanbul")
      expect(provinces).toContain("(az siparişli il)")
      expect(provinces).not.toContain("Ankara")
      expect(toolResult(requests[1], "shipping_wait")).toContain("longest_waiting_orders")
      expect(toolResult(requests[1], "return_reasons")).toMatch(/"current":0/)
      const sent = JSON.stringify(requests.map((request) => request.messages))
      for (const personal of [
        "Ayşe",
        "Yılmaz",
        "ayse@example.com",
        "05321112233",
        "Demo Sokak",
        "Kadıköy",
        "Çankaya",
        "Ankara",
      ]) {
        expect(sent).not.toContain(personal)
      }
    })

    it("does not offer a read-only member the carts left behind", async () => {
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const requests = script([() => ({ text: "Bakamıyorum.", usage: USAGE })])

      const answer = await turn(readonly.headers, { message: "terk edilen sepetler" })

      expect(answer.status).toBe(200)
      const offered = (requests[0]?.tools ?? []).map((tool) => tool.name)
      expect(offered).not.toContain("abandoned_carts_report")
      expect(offered).toEqual(
        expect.arrayContaining(["returns_report", "reviews_summary", "shipping_delays"])
      )
      // No marketplace channel is sold to this shop: the tool is not offered either
      expect(offered).not.toContain("marketplace_status")
    })
  },
})
