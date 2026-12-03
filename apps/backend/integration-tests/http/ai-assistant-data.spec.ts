import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { FORGOTTEN_READ } from "../../src/lib/ai/assistant/forget-reads"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeToolConnector } from "../../src/lib/ai/connectors/fake-tools"
import type { ConverseRequest, ConverseResult } from "../../src/lib/ai/connectors/types"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { assistantToolsFor } from "../../src/workflows/ai/chat-tools"
import { createAdminUser } from "../helpers/admin"
import { aiRecords, connectFake, pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"

jest.setTimeout(120 * 1000)

interface Turn {
  conversation_id: string
  messages: { role: string; text: string; open_in_chat?: { question: string } }[]
}

type Step = (request: ConverseRequest) => ConverseResult

const USAGE = { inputTokens: 10, outputTokens: 5 }
const ADDRESS = { first_name: "Ayşe", last_name: "Yılmaz", address_1: "Demo Sokak 1" }
const QUESTION = "en çok harcayan müşteriler kim"

/**
 * adr/0079 Ek 2026-12-03: the side assistant answers a data question with
 * the chat's read tools on the fake service (each answer scripted): the
 * service sees customers under aliases only, the reply carries "Sohbette
 * aç" with the person's own question, the read tool's result is not kept
 * in the conversation, and a role gets only the read tools it may GET.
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

    async function orders() {
      const shop = await stockShop(getContainer())
      const { variantId } = await stockedProduct(getContainer(), shop, "yardimci-kupa", 50)
      const order = (email: string) =>
        placeOrder(getContainer(), {
          ...shop,
          items: [{ variant_id: variantId, quantity: 1 }],
          email,
          address: ADDRESS,
        })
      await order("ayse@example.com")
      await order("ayse@example.com")
      const customers = getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)
      const [ayse] = await customers.listCustomers({ email: "ayse@example.com" })
      if (ayse === undefined) {
        throw new Error("the order left no customer")
      }
      await customers.updateCustomers(ayse.id, { first_name: "Ayşe", last_name: "Yılmaz" })
    }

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

    it("answers from a report under aliases, offers the chat with the person's own question and keeps no data", async () => {
      await orders()
      const requests = script([
        () => ({
          toolCalls: [{ id: "c1", name: "customers_report", arguments: '{"period":"7d"}' }],
          usage: USAGE,
        }),
        (request) => {
          const shown = request.messages.find(
            (each) => each.role === "tool" && each.content.includes("top_customers")
          )
          const alias = /Müşteri [0-9A-F]{4}/.exec(shown?.content ?? "")?.[0] ?? ""
          return {
            text: `Son 7 günde en çok harcayan ${alias}. Adlarıyla tam liste sohbette.`,
            toolCalls: [{ id: "c2", name: "offer_chat", arguments: '{"reason":"names"}' }],
            usage: USAGE,
          }
        },
      ])

      const first = await turn(owner.headers, { message: QUESTION })

      expect(first.status).toBe(200)
      const reply = first.data.messages[1]
      expect(reply?.text).toMatch(/^Son 7 günde en çok harcayan Müşteri [0-9A-F]{4}\./)
      expect(reply?.open_in_chat).toEqual({ question: QUESTION })
      // Two model calls, the closing tool spent none more; the service never saw a name
      expect(requests).toHaveLength(2)
      const sent = JSON.stringify(requests.map((request) => request.messages))
      expect(sent).toMatch(/Müşteri [0-9A-F]{4}/)
      expect(sent).not.toContain("Ayşe")
      expect(sent).not.toContain("ayse@example.com")
      expect(JSON.stringify(first.data)).not.toContain("Ayşe")
      const usages = await aiRecords(getContainer()).usages()
      expect(usages).toHaveLength(2)

      // The next turn's history: the call answered, the report's rows gone, the reply once
      const again = script([() => ({ text: "Tamam.", usage: USAGE })])
      const second = await turn(owner.headers, {
        conversation_id: first.data.conversation_id,
        message: "teşekkürler",
      })
      expect(second.status).toBe(200)
      expect(second.data.messages[1]?.open_in_chat).toBeUndefined()
      const history = again[0]?.messages ?? []
      const results = history.filter((each) => each.role === "tool")
      expect(results.map((each) => each.content)).toContain(FORGOTTEN_READ)
      expect(JSON.stringify(history)).not.toContain("top_customers")
      expect(
        history.filter((each) => each.role === "assistant" && each.content === reply?.text)
      ).toHaveLength(1)
    })

    it("gives a role only the read tools it may GET", async () => {
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const requests = script([() => ({ text: "Bakamıyorum.", usage: USAGE })])

      const answer = await turn(readonly.headers, { message: "son 30 günün satışları" })

      expect(answer.status).toBe(200)
      expect(answer.data.messages[1]?.open_in_chat).toBeUndefined()
      const offered = (requests[0]?.tools ?? []).map((tool) => tool.name).sort()
      const allowed = assistantToolsFor("readonly", new Set([AI_ASSISTANT]))
        .map((tool) => tool.id)
        .sort()
      expect(offered).toEqual(allowed)
      for (const name of ["show_table", "show_chart", "suggest_followups"]) {
        expect(offered).not.toContain(name)
      }
    })
  },
})
