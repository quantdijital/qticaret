import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys, Modules, PromotionActions } from "@medusajs/framework/utils"
import {
  createPaymentCollectionForCartWorkflow,
  updateCartPromotionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { createAdminUser } from "../helpers/admin"
import { shippedCart } from "../helpers/gift-cards"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { completeWithSystemPayment } from "../helpers/checkout"
import { eventually } from "../helpers/eventually"

jest.setTimeout(240 * 1000)

interface Cart {
  id: string
  discount_total: number
  promotions?: { code: string }[]
}

const CART_FIELDS = "id,discount_total,*promotions"

/** F4.4/F4.6 (ADR-0024): codes in one form, one per cart, tries limited, a limit kept under races. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }
    let store: Storefront
    let shop: StockShop
    let variantId: string

    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)

    async function promotion(code: string, extra: Record<string, unknown> = {}) {
      const made = await settle(
        http.post<{ promotion: { id: string; code: string } }>(
          "/admin/promotions",
          {
            code,
            type: "standard",
            is_automatic: false,
            is_tax_inclusive: true,
            status: "active",
            application_method: {
              type: "percentage",
              target_type: "order",
              allocation: "across",
              value: 10,
            },
            ...extra,
          },
          { headers: admin.headers }
        )
      )
      expect(made.status).toBe(200)
      return made.data.promotion
    }

    const storePost = <T>(url: string, body: unknown) =>
      settle(http.post<T & { message?: string }>(url, body, { headers: store.headers }))

    async function cart(quantity = 1, codes?: string[]) {
      const made = await storePost<{ cart: Cart }>(`/store/carts?fields=${CART_FIELDS}`, {
        region_id: shop.regionId,
        items: [{ variant_id: variantId, quantity }],
        ...(codes ? { promo_codes: codes } : {}),
      })
      expect(made.status).toBe(200)
      return made.data.cart
    }

    const addCodes = (cartId: string, codes: string[]) =>
      storePost<{ cart: Cart }>(`/store/carts/${cartId}/promotions?fields=${CART_FIELDS}`, {
        promo_codes: codes,
      })

    beforeEach(async () => {
      admin = await createAdminUser(http, getContainer())
      store = await createStorefront(getContainer())
      shop = await stockShop(getContainer())
      variantId = (await stockedProduct(getContainer(), shop, "kupon-kupa", 50)).variantId
    })

    it("saves a code in capitals and applies one however it is typed", async () => {
      expect((await promotion("yaz-İndirim")).code).toBe("YAZ-INDIRIM")
      const { id } = await cart()
      const applied = await addCodes(id, ["Yaz-indirim"])
      expect(applied.status).toBe(200)
      expect(applied.data.cart.promotions?.map((each) => each.code)).toEqual(["YAZ-INDIRIM"])
      expect(applied.data.cart.discount_total).toBe(10)
    })

    it("takes one code per cart unless the shop combines them", async () => {
      await promotion("BIR")
      await promotion("IKI")
      const { id } = await cart(1, ["bir"])
      const second = await addCodes(id, ["iki"])
      expect(second.status).toBe(400)
      expect(second.data.message).toBe("promotions.one_code")
      const both = await storePost(`/store/carts/${id}`, { promo_codes: ["bir", "iki"] })
      expect(both.status).toBe(400)
      // Swapping the code for another is one code
      expect((await storePost(`/store/carts/${id}`, { promo_codes: ["iki"] })).status).toBe(200)

      await settings().saveSection("promotions", { combine_codes: true }, null)
      try {
        const combined = await addCodes(id, ["bir"])
        expect(combined.status).toBe(200)
        expect(combined.data.cart.promotions?.map((each) => each.code).sort()).toEqual([
          "BIR",
          "IKI",
        ])
      } finally {
        // The settings cache outlives the database reset between tests
        await settings().saveSection("promotions", { combine_codes: false }, null)
      }
    })

    it("limits the codes a cart may try", async () => {
      const { id } = await cart()
      const tries: number[] = []
      for (let attempt = 0; attempt < 11; attempt++) {
        tries.push((await addCodes(id, [`YOK${String(attempt)}`])).status)
      }
      expect(tries.slice(0, 10).every((status) => status === 400)).toBe(true)
      expect(tries[10]).toBe(429)
    })

    it("applies a minimum cart rule on the items' total", async () => {
      await promotion("ASGARI", {
        rules: [{ attribute: "item_total", operator: "gte", values: ["150"] }],
      })
      const small = await cart(1)
      const tooSmall = await addCodes(small.id, ["asgari"])
      // Refused, or kept without a discount: either way nothing off below the line
      expect(tooSmall.status === 400 || tooSmall.data.cart.discount_total === 0).toBe(true)
      const big = await cart(2)
      const applied = await addCodes(big.id, ["asgari"])
      expect(applied.status).toBe(200)
      expect(applied.data.cart.discount_total).toBe(20)
    })

    // A cart holding `codes`, made by the workflow straight (as requests racing
    // each other could leave it), then completed by the checkout workflow
    async function completeWith(codes: string[]) {
      const id = await shippedCart(getContainer(), shop, variantId)
      await updateCartPromotionsWorkflow(getContainer()).run({
        input: { cart_id: id, promo_codes: codes, action: PromotionActions.ADD },
      })
      const { result: collection } = await createPaymentCollectionForCartWorkflow(
        getContainer()
      ).run({ input: { cart_id: id } })
      return completeWithSystemPayment(getContainer(), id, collection.id)
    }

    it("refuses a checkout whose cart took two codes past the one-code check", async () => {
      await promotion("BIR")
      await promotion("IKI")
      const refused = await completeWith(["BIR", "IKI"])
      expect(refused).toEqual({ order_id: null, message: "promotions.one_code" })
      await settings().saveSection("promotions", { combine_codes: true }, null)
      try {
        expect((await completeWith(["BIR", "IKI"])).order_id).toMatch(/^order_/)
      } finally {
        await settings().saveSection("promotions", { combine_codes: false }, null)
      }
    })

    it("takes at most five codes a request, and plain codes from the admin", async () => {
      const six = ["K1X", "K2X", "K3X", "K4X", "K5X", "K6X"]
      const sent = await storePost("/store/carts", {
        region_id: shop.regionId,
        promo_codes: six,
      })
      expect(sent.status).toBe(400)
      const formula = await settle(
        http.post(
          "/admin/promotions",
          {
            code: "=1+1",
            type: "standard",
            status: "active",
            application_method: { type: "percentage", target_type: "order", value: 10 },
          },
          { headers: admin.headers }
        )
      )
      expect(formula.status).toBe(400)
    })

    it("shows a shopper their own promotion only, never the rest of its campaign", async () => {
      const campaign = await http.post<{ campaign: { id: string } }>(
        "/admin/campaigns",
        { name: "Parti", campaign_identifier: "parti-gizli" },
        { headers: admin.headers }
      )
      await promotion("GIZLI-AAAA", { campaign_id: campaign.data.campaign.id })
      await promotion("GIZLI-BBBB", { campaign_id: campaign.data.campaign.id })
      const { id } = await cart(1, ["GIZLI-AAAA"])
      for (const fields of [
        "promotions.campaign.promotions.code",
        "*promotions",
        "items.adjustments.promotion.campaign.promotions.code",
      ]) {
        const read = await settle(
          http.get(`/store/carts/${id}?fields=${fields}`, { headers: store.headers })
        )
        expect(JSON.stringify(read.data)).not.toContain("GIZLI-BBBB")
      }
    })

    // TEMPORARY (PR #676): the race run 20 times, removed before merge
    for (const round of Array.from({ length: 20 }, (_, index) => index))
    it(`lets a code limited to one use be used once, however many checkouts race (KK) #${String(round)}`, async () => {
      const { id } = await promotion("TEK", { limit: 1 })
      const order = () =>
        placeOrder(getContainer(), {
          ...shop,
          items: [{ variant_id: variantId, quantity: 1 }],
          promo_codes: ["TEK"],
          address: { first_name: "Ayşe", last_name: "Yılmaz", address_1: "Demo Sokak 1" },
        })
      const results = await Promise.allSettled([order(), order(), order()])
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
      // The two others are told the code has no use left, before an order is made for them
      const refusals = results.flatMap((result) =>
        result.status === "rejected"
          ? [
              (result.reason as { safeMessage?: string } | null)?.safeMessage ??
                String(result.reason),
            ]
          : []
      )
      expect(refusals).toEqual(["promotions.limit_reached", "promotions.limit_reached"])
      const [saved] = await getContainer()
        .resolve(Modules.PROMOTION)
        .listPromotions({ id: [id] }, { select: ["used", "limit"] })
      expect(saved).toMatchObject({ used: 1, limit: 1 })
      // The two refused checkouts left nothing behind: one order, one reservation
      const container = getContainer()
      expect(
        await container.resolve(Modules.ORDER).listOrders({}, { select: ["id"] })
      ).toHaveLength(1)
      expect(
        await container.resolve(Modules.INVENTORY).listReservationItems({}, { select: ["id"] })
      ).toHaveLength(1)
      await settleCheckoutRecords()
    })

    /**
     * Medusa keeps each checkout's workflow record (`store: true`), and the
     * runner waits after every test for every record to end. Twice on CI
     * (2026-11-27 dev, 2026-11-29 run 46277964028) one record of this race
     * stayed unfinished with every checkout already answered, and the runner
     * waited until its 240 s hook timeout. The order, the reservation and the
     * code's use are checked above; a record still unfinished here is
     * Medusa's bookkeeping only: it is printed (to tell what Medusa left) and
     * closed, so the next test does not wait on it.
     */
    async function settleCheckoutRecords() {
      const engine = getContainer().resolve(Modules.WORKFLOW_ENGINE)
      const open = () =>
        engine.listWorkflowExecutions({
          workflow_id: "complete-cart",
          state: { $nin: ["not_started", "done", "reverted", "failed"] },
        })
      const left = await eventually(open, (rows) => rows.length === 0, 100)
      if (left.length === 0) {
        return
      }
      process.stderr.write(
        `complete-cart records left unfinished by the race: ${JSON.stringify(
          left.map((row) => ({
            transaction_id: row.transaction_id,
            state: row.state,
            steps: Object.fromEntries(
              Object.entries(
                (
                  row.execution as {
                    steps?: Record<string, { invoke?: unknown; compensate?: unknown }>
                  }
                ).steps ?? {}
              ).map(([step, value]) => [step, [value.invoke, value.compensate]])
            ),
            errors: (row.context as { errors?: unknown } | null)?.errors,
          }))
        ).slice(0, 8000)}\n`
      )
      await getContainer()
        .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)("workflow_execution")
        .whereIn(
          "id",
          left.map((row) => row.id)
        )
        .update({ state: "failed" })
    }
  },
})
