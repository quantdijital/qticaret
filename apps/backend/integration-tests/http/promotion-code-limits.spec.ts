import type { ILockingModule } from "@medusajs/framework/types"
import { Modules, PromotionActions } from "@medusajs/framework/utils"
import {
  createPaymentCollectionForCartWorkflow,
  updateCartPromotionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PROMOTION_LIMIT_KEY } from "../../src/workflows/promotions/usage-limits"
import { USAGE_LOCK_WAIT_MS } from "../../src/workflows/promotions/usage-claim"
import { completeWithSystemPayment } from "../helpers/checkout"
import { eventually } from "../helpers/eventually"
import { shippedCart } from "../helpers/gift-cards"
import { failOrderLineReservation, stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

/**
 * A code limited in uses, with checkouts that started before its last use
 * went (CI 2026-12-02, run 46971390164): the one after is refused before
 * its order and its payment, and a checkout that fails gives its use and
 * its hold back.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    let shop: StockShop
    let variantId: string

    beforeEach(async () => {
      shop = await stockShop(getContainer())
      variantId = (await stockedProduct(getContainer(), shop, "sinirli-kupa", 50)).variantId
    })

    async function limitedCode(code: string) {
      const [made] = await getContainer()
        .resolve(Modules.PROMOTION)
        .createPromotions([
          {
            code,
            type: "standard",
            status: "active",
            is_automatic: false,
            limit: 1,
            application_method: {
              type: "percentage",
              target_type: "order",
              allocation: "across",
              value: 10,
            },
          },
        ])
      return made?.id ?? ""
    }

    // A cart with the code applied and its payment started, as before the last use went
    async function cartWith(code: string) {
      const id = await shippedCart(getContainer(), shop, variantId)
      await updateCartPromotionsWorkflow(getContainer()).run({
        input: { cart_id: id, promo_codes: [code], action: PromotionActions.ADD },
      })
      const { result } = await createPaymentCollectionForCartWorkflow(getContainer()).run({
        input: { cart_id: id },
      })
      return { id, collectionId: result.id }
    }

    const usedOf = async (id: string) => {
      const [saved] = await getContainer()
        .resolve(Modules.PROMOTION)
        .listPromotions({ id: [id] }, { select: ["used"] })
      return saved?.used ?? null
    }

    const orderCount = async () =>
      (
        await getContainer()
          .resolve(Modules.ORDER)
          .listOrders({}, { select: ["id"] })
      ).length

    // Free when another owner can take it at once
    async function lockIsFree(promotionId: string) {
      const locking = getContainer().resolve<ILockingModule>(Modules.LOCKING)
      const key = `${PROMOTION_LIMIT_KEY}${promotionId}`
      try {
        await locking.acquire(key, { ownerId: "probe", expire: 5 })
      } catch {
        return false
      }
      await locking.release(key, { ownerId: "probe" })
      return true
    }

    it("refuses the checkout after a code's last use before its order and its payment", async () => {
      const promotionId = await limitedCode("SONHAK")
      const first = await cartWith("SONHAK")
      const second = await cartWith("SONHAK")

      const placed = await completeWithSystemPayment(getContainer(), first.id, first.collectionId)
      expect(placed.order_id).toMatch(/^order_/)
      const started = Date.now()
      const refused = await completeWithSystemPayment(
        getContainer(),
        second.id,
        second.collectionId
      )
      expect(refused).toEqual({ order_id: null, message: "promotions.limit_reached" })
      // It waited for the placed one's hold to go, not for its wait to run out
      expect(Date.now() - started).toBeLessThan(USAGE_LOCK_WAIT_MS)

      expect(await usedOf(promotionId)).toBe(1)
      expect(await orderCount()).toBe(1)
      // No money moved for the refused one: no payment, its session not authorized
      const [collection] = await getContainer()
        .resolve(Modules.PAYMENT)
        .listPaymentCollections(
          { id: [second.collectionId] },
          { relations: ["payments", "payment_sessions"] }
        )
      expect(collection?.payments ?? []).toEqual([])
      expect(collection?.payment_sessions?.length).toBeGreaterThan(0)
      expect(collection?.payment_sessions?.map((session) => session.status)).not.toContain(
        "authorized"
      )
      expect(await eventually(() => lockIsFree(promotionId), Boolean)).toBe(true)
    })

    it("gives the use and the hold back when a checkout fails after its order is made", async () => {
      const promotionId = await limitedCode("GERIVER")
      const failing = await cartWith("GERIVER")
      const next = await cartWith("GERIVER")

      const down = failOrderLineReservation(getContainer(), variantId, new Error("shelf down"))
      let failed: Awaited<ReturnType<typeof completeWithSystemPayment>>
      try {
        failed = await completeWithSystemPayment(getContainer(), failing.id, failing.collectionId)
      } finally {
        down.restore()
      }
      expect(failed.order_id).toBeNull()
      expect(down.calls.some((call) => call.rejected)).toBe(true)
      expect(await orderCount()).toBe(0)
      expect(await usedOf(promotionId)).toBe(0)
      // Let go by the compensation, not left to expire
      expect(await lockIsFree(promotionId)).toBe(true)

      const placed = await completeWithSystemPayment(getContainer(), next.id, next.collectionId)
      expect(placed.order_id).toMatch(/^order_/)
      expect(await usedOf(promotionId)).toBe(1)
    })
  },
})
