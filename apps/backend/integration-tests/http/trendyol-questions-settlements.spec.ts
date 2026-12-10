import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { pollQuestionsLocked } from "../../src/workflows/marketplace/questions-sync"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { stockShop, stockedProduct } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface QuestionRow {
  id: string
  remote_id: string
  text: string
  user_name: string | null
  status: string
  answer_state: string | null
  answer_error: string | null
  erased_at: string | null
}

/**
 * T-P9: Trendyol's customer questions read into the Sorular tab (the name
 * masked, the asker's id never kept), answered once from the panel (a
 * second click is 409, a refusal keeps the marketplace's reason), a
 * rejected answer an issue, a question erased for KVKK stays erased; the
 * settlement statement read whole or not at all, never doubled, summed by
 * period, and the product row's net after commission with a loss under
 * the variant's cost.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeTrendyol
    let headers: Record<string, string>
    const ROOT = "/admin/marketplaces/trendyol"

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const poll = async () =>
      pollQuestionsLocked(container(), "trendyol", await openAdapter(container(), "trendyol"))
    const get = <T>(path: string) => settle(http.get<T>(`${ROOT}${path}`, { headers }))
    const post = <T>(path: string, body: unknown) =>
      settle(http.post<T>(`${ROOT}${path}`, body, { headers }))
    const remoteId = () => Math.floor(Math.random() * 1_000_000_000) + 1
    const ask = (status = "WAITING_FOR_ANSWER") => {
      const id = remoteId()
      const at = Date.now() - 60_000
      fake.finance.questions.push({
        id,
        text: `Bu bıçak paslanır mı? ${String(id)}`,
        creationDate: at,
        lastModifiedDate: at,
        status,
        productName: "Şef bıçağı",
        productMainId: "SB-1",
        webUrl: "https://www.trendyol.com/x",
        userName: "Mehmet Kaya",
        customerId: 987654321,
      })
      return id
    }
    const rowOf = async (id: number) => {
      const [row] = await marketplace().listMarketplaceQuestions({ remote_id: String(id) })
      return row as unknown as QuestionRow
    }

    beforeAll(async () => {
      fake = await startFakeTrendyol()
      process.env["TRENDYOL_BASE_URL"] = fake.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      await fake.close()
    })

    beforeEach(async () => {
      const owner = await createAdminUser(http, getContainer())
      headers = owner.headers
      const pushed = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(
            doc(nextSerial(), {
              limits: { ...NO_LIMITS },
              platform_flags: { [MARKETPLACES_TRENDYOL]: true },
            })
          )
        )
      )
      expect(pushed.status).toBe(200)
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/trendyol",
          {
            settings: { seller_id: fake.account.sellerId, test_mode: false },
            secrets: { api_key: fake.account.apiKey, api_secret: fake.account.apiSecret },
          },
          { headers }
        )
      )
      expect(saved.status).toBe(200)
    })

    it("reads questions masked and answers each once; a refusal keeps its reason", async () => {
      const waiting = ask()
      const refused = ask()
      fake.finance.refuseAnswer.set(String(refused), "Yanıt kurallara aykırı")
      await poll()

      const row = await rowOf(waiting)
      expect(row).toMatchObject({ status: "waiting", user_name: "M*** K***" })
      expect(JSON.stringify(row)).not.toContain("987654321")
      expect(JSON.stringify(row)).not.toContain("Mehmet")

      const open = await get<{ questions: QuestionRow[]; open_count: number }>(
        "/questions?filter=open&limit=100"
      )
      expect(open.status).toBe(200)
      expect(open.data.questions.map((each) => each.remote_id)).toContain(String(waiting))

      const short = await post<{ message: string }>(`/questions/${row.id}/answer`, {
        text: " kısa ",
      })
      expect([short.status, short.data.message]).toEqual([
        400,
        "marketplaces.question_answer_length",
      ])

      const answer = "Merhaba, çeliğimiz paslanmaz; kuru tutmanızı öneririz."
      const [first, second] = await Promise.all([
        post<{ outcome: string }>(`/questions/${row.id}/answer`, { text: answer }),
        post<{ outcome: string }>(`/questions/${row.id}/answer`, { text: answer }),
      ])
      expect([first.status, second.status].sort()).toEqual([200, 409])
      expect(
        fake.finance.answers.filter((each) => each.questionId === String(waiting))
      ).toHaveLength(1)
      expect(await rowOf(waiting)).toMatchObject({
        answer_state: "sent",
        status: "pending_approval",
      })

      const refusedRow = await rowOf(refused)
      const no = await post<{ message: string }>(`/questions/${refusedRow.id}/answer`, {
        text: answer,
      })
      expect([no.status, no.data.message]).toEqual([400, "marketplaces.question_answer_refused"])
      expect(await rowOf(refused)).toMatchObject({
        answer_state: "failed",
        answer_error: "Yanıt kurallara aykırı",
      })
    })

    it("turns a rejected answer into an issue, and keeps an erased question erased", async () => {
      const id = ask()
      await poll()
      const row = await rowOf(id)
      const sent = await post(`/questions/${row.id}/answer`, {
        text: "Merhaba, ürünümüz paslanmaz çeliktir.",
      })
      expect(sent.status).toBe(200)

      const remote = fake.finance.questions.find((each) => each.id === id)
      if (!remote) {
        throw new Error("the fake lost its question")
      }
      remote.status = "REJECTED"
      remote.rejectedAnswer = {
        text: "x",
        reason: "İletişim bilgisi içeriyor",
        creationDate: Date.now(),
      }
      remote.lastModifiedDate = Date.now()
      await poll()
      expect(await rowOf(id)).toMatchObject({ status: "rejected", answer_state: "rejected" })
      const issues = await marketplace().listMarketplaceIssues({
        subject_type: "question",
        subject_id: row.id,
        resolved_at: null,
      })
      expect(issues.map((issue) => issue.trigger_type)).toEqual(["question_answer_rejected"])

      const erased = await settle(http.delete(`${ROOT}/questions/${row.id}`, { headers }))
      expect(erased.status).toBe(200)
      remote.lastModifiedDate = Date.now()
      await poll()
      expect(await rowOf(id)).toMatchObject({ text: "", user_name: null })
      expect((await rowOf(id)).erased_at).toBeTruthy()
    })

    it("reads the statement whole or not at all, once, and shows net and loss", async () => {
      const shop = await stockShop(container())
      const barcode = `TP9-${String(Date.now())}`
      const product = await stockedProduct(container(), shop, `tp9-${barcode.toLowerCase()}`, 5)
      await marketplace().createMarketplaceListings({
        channel: "trendyol",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: barcode,
        barcode,
        status: "active",
        last_sent_price: 12000,
        // A stock-price run that happens to send meanwhile keeps the 120 ₺ (not the 100 ₺ product's)
        price_override: { sale_price: 12000 },
      })
      const costed = await settle(
        http.post(
          `/admin/products/${product.productId}/catalog`,
          { variants: { [product.variantId]: { cost: 110 } } },
          { headers }
        )
      )
      expect(costed.status).toBe(200)

      const orderNumber = String(remoteId())
      const at = Date.now() - 2 * 24 * 60 * 60 * 1000
      fake.finance.settlements.push(
        {
          id: `${orderNumber}-s`,
          transactionType: "Sale",
          transactionDate: at,
          barcode,
          orderNumber,
          shipmentPackageId: 4242,
          credit: 120,
          debt: 0,
          commissionRate: 21.5,
          commissionAmount: -25.8,
          sellerRevenue: 94.2,
        },
        {
          id: `${orderNumber}-r`,
          transactionType: "Return",
          transactionDate: at,
          barcode,
          orderNumber,
          shipmentPackageId: 4242,
          debt: 120,
          credit: 0,
          commissionRate: 21.5,
          commissionAmount: 25.8,
          sellerRevenue: -94.2,
        }
      )

      fake.finance.failSettlements = true
      const failed = await post("/settlements/refresh", {})
      expect(failed.status).toBeGreaterThanOrEqual(400)
      expect(
        await marketplace().listMarketplaceSettlements({ order_number: orderNumber })
      ).toHaveLength(0)

      fake.finance.failSettlements = false
      for (let round = 0; round < 2; round += 1) {
        const refreshed = await post("/settlements/refresh", {})
        expect(refreshed.status).toBe(200)
      }
      expect(
        await marketplace().listMarketplaceSettlements({ order_number: orderNumber })
      ).toHaveLength(2)

      const period = await get<{
        orders: {
          order_number: string
          sales: number
          returns: number
          commission: number
          net: number
        }[]
      }>("/settlements")
      expect(period.status).toBe(200)
      expect(period.data.orders.find((each) => each.order_number === orderNumber)).toMatchObject({
        sales: 12000,
        returns: 12000,
        commission: 0,
        net: 0,
      })

      const products = await get<{
        products: { id: string; economics: { net: number; loss: boolean; cost: number } | null }[]
      }>(`/products?q=${encodeURIComponent(`tp9-${barcode.toLowerCase()}`)}`)
      expect(
        products.data.products.find((each) => each.id === product.productId)?.economics
      ).toEqual({
        commission_rate: 21.5,
        net: 7850,
        cost: 11000,
        loss: true,
      })
    })
  },
})
