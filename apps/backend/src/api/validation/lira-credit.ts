import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { isLira } from "../../lib/payments/currency"
import { decodedSegment, routePath, routePathKeepingCase } from "../http/request-path"

/**
 * Gift cards and store credit are lira (docs/24 §3 D1-3): the shop sells
 * cards in lira and its ledger, refunds and invoices read them so. So a
 * card or a store credit account is made in `try` only (400
 * `gift_cards.lira_only`), and a cart in another currency (the `/en`
 * market's) takes neither (400 `international.credit_not_allowed`): the
 * loyalty plugin would spend lira 1:1 as dollars. The payment's start and
 * completion refuse such a cart too (`international/checkout-guard.ts`);
 * this says it when the code is entered. Registered without `methods`,
 * before the plugin validates the body; an unknown cart is the plugin's.
 */

// Made at the collection: a card, a store credit account
const MADE = new Set(["/admin/gift-cards", "/admin/store-credit-accounts"])
const CART_CREDIT = /^\/store\/carts\/(?<cart>[^/]+)\/(?:gift-cards|store-credits)$/iu

const bodyCurrency = (body: unknown): unknown =>
  typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)["currency_code"]
    : undefined

async function cartCurrency(req: MedusaRequest, cartId: string): Promise<string | null> {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["currency_code"],
    filters: { id: cartId },
  })
  return (data[0] as { currency_code?: string | null } | undefined)?.currency_code ?? null
}

async function check(req: MedusaRequest): Promise<void> {
  if (req.method !== "POST") {
    return
  }
  const path = routePath(req)
  if (MADE.has(path)) {
    const currency = bodyCurrency(req.body)
    // A missing or non-text currency is the plugin's own 400
    if (typeof currency === "string" && !isLira(currency)) {
      throw new ValidationError("gift_cards.lira_only", { field: "currency_code" })
    }
    return
  }
  const cart = CART_CREDIT.exec(routePathKeepingCase(req))?.groups?.["cart"]
  if (cart !== undefined) {
    const currency = await cartCurrency(req, decodedSegment(cart))
    if (currency !== null && !isLira(currency)) {
      throw new ValidationError("international.credit_not_allowed", { field: "code" })
    }
  }
}

export function liraCreditOnly(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  check(req).then(
    () => {
      next()
    },
    (error: unknown) => {
      next(error)
    }
  )
}
