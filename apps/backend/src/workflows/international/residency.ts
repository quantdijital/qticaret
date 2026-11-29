import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { bookingMarkOf } from "../../lib/booking/cart-lines"
import { bookingFlow } from "../../lib/booking/flow"
import { ConflictError, ValidationError } from "../../lib/errors"
import {
  RESIDENCY_KEY,
  mustPayInLira,
  residencyIssue,
  residencyOf,
} from "../../lib/international/residency"
import type { ResidencyAnswersType, ResidencyRecord } from "../../lib/international/residency"

type Container = Pick<MedusaContainer, "resolve">

interface CartRow {
  id: string
  currency_code?: string | null
  completed_at?: unknown
  sales_channel_id?: string | null
  metadata?: Record<string, unknown> | null
  items?: ({ product_id?: string | null; metadata?: unknown } | null)[] | null
}

async function cartOf(container: Container, cartId: string): Promise<CartRow | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "currency_code",
      "completed_at",
      "sales_channel_id",
      "metadata",
      "items.product_id",
      "items.metadata",
    ],
    filters: { id: cartId },
  })
  return data[0] as CartRow | undefined
}

/** Whether any of these products is a service (every dated product is one). */
async function holdsService(container: Container, productIds: string[]): Promise<boolean> {
  if (productIds.length === 0) {
    return false
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "product_extension.kind"],
    filters: { id: productIds },
  })
  return (data as { product_extension?: { kind?: string | null } | null }[]).some(
    (product) => product.product_extension?.kind === "service"
  )
}

/**
 * Whether the shop asks this cart for the declaration: the setting is on
 * (read while dated selling is on, `bookingFlow`) and a line is a dated
 * one or a service product. The currency is the caller's to weigh.
 */
async function askedOf(container: Container, cart: CartRow): Promise<boolean> {
  if (!(await bookingFlow(container)).residency_declaration) {
    return false
  }
  const lines = (cart.items ?? []).flatMap((line) => (line ? [line] : []))
  if (lines.some((line) => bookingMarkOf(line.metadata) !== null)) {
    return true
  }
  const ids = [...new Set(lines.flatMap((line) => (line.product_id ? [line.product_id] : [])))]
  return holdsService(container, ids)
}

const currencyOf = (cart: CartRow) => (cart.currency_code ?? "try").toLowerCase()

/**
 * Stops the payment of a foreign-currency cart the shop asks the
 * declaration of when it has none, or when its buyer declared being a
 * Turkish citizen resident in Turkey (docs/24 D1-6): that cart is paid in
 * lira. Run with the international checkout's other rules.
 */
export async function assertCartResidency(container: Container, cartId: string): Promise<void> {
  const cart = await cartOf(container, cartId)
  if (!cart || currencyOf(cart) === "try") {
    return
  }
  const issue = residencyIssue({
    currency: currencyOf(cart),
    asked: await askedOf(container, cart),
    declaration: residencyOf(cart.metadata),
  })
  if (issue) {
    throw new ValidationError(issue.key, { field: issue.field })
  }
}

export interface ResidencyView {
  /** The storefront asks the two questions before the payment. */
  asked: boolean
  declaration: ResidencyAnswersType | null
  /** The answers given mean the cart is paid in lira. */
  lira_required: boolean
}

/** This storefront's open cart, or 404 (another channel's reads as missing) / 409 (completed). */
async function openCart(
  container: Container,
  cartId: string,
  salesChannelIds: readonly string[]
): Promise<CartRow> {
  const cart = await cartOf(container, cartId)
  if (!cart || !salesChannelIds.includes(cart.sales_channel_id ?? "")) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cart.unknown")
  }
  if (cart.completed_at) {
    throw new ConflictError("cart.completed")
  }
  return cart
}

async function viewOf(container: Container, cart: CartRow): Promise<ResidencyView> {
  const kept = residencyOf(cart.metadata)
  const declaration = kept
    ? { turkish_citizen: kept.turkish_citizen, resident_in_turkey: kept.resident_in_turkey }
    : null
  const asked = currencyOf(cart) !== "try" && (await askedOf(container, cart))
  return {
    asked,
    declaration,
    lira_required: asked && declaration !== null && mustPayInLira(declaration),
  }
}

/** GET /store/carts/:id/residency: whether the cart asks the declaration, and the one given. */
export async function cartResidencyView(
  container: Container,
  cartId: string,
  salesChannelIds: readonly string[]
): Promise<ResidencyView> {
  return viewOf(container, await openCart(container, cartId, salesChannelIds))
}

export interface RecordInput {
  cart_id: string
  record: ResidencyRecord
}

export interface Undo {
  cart_id: string
  before: Record<string, unknown> | null
}

/**
 * Writes the record on the cart, read again under the cart's lock: a cart
 * completed since the route's check is refused (409), not written.
 */
export async function writeResidency(
  container: Container,
  input: RecordInput
): Promise<Undo | null> {
  const carts = container.resolve(Modules.CART)
  const [cart] = await carts.listCarts(
    { id: input.cart_id },
    { select: ["id", "metadata", "completed_at"] }
  )
  if (!cart) {
    return null
  }
  if (cart.completed_at) {
    throw new ConflictError("cart.completed")
  }
  const before = cart.metadata ?? null
  await carts.updateCarts(input.cart_id, {
    metadata: { ...before, [RESIDENCY_KEY]: input.record },
  })
  return { cart_id: input.cart_id, before }
}

const recordResidencyStep = createStep(
  "international-record-residency",
  async (input: RecordInput, { container }) => {
    const undo = await writeResidency(container, input)
    return new StepResponse(undo !== null, undo)
  },
  async (undo: Undo | null | undefined, { container }) => {
    if (!undo) {
      return
    }
    await container.resolve(Modules.CART).updateCarts(undo.cart_id, { metadata: undo.before ?? {} })
  }
)

/**
 * Writes the declaration on the cart under its own lock, so another writer
 * of its metadata (the order note, the language) never drops a key.
 */
export const recordResidencyWorkflow = createWorkflow(
  "international-record-residency",
  (input: RecordInput) => {
    acquireLockStep({ key: input.cart_id, timeout: 5, ttl: 30 })
    const recorded = recordResidencyStep(input)
    releaseLockStep({ key: input.cart_id })
    return new WorkflowResponse(recorded)
  }
)

/**
 * POST /store/carts/:id/residency: the buyer's two answers kept on the
 * cart, replacing any before. Refused where the cart asks nothing (a lira
 * cart, no service line, the setting off): nothing is kept that is not
 * needed. Answered as GET reads it.
 */
export async function declareResidency(
  container: MedusaContainer,
  cartId: string,
  salesChannelIds: readonly string[],
  answers: ResidencyAnswersType,
  now: Date = new Date()
): Promise<ResidencyView> {
  const cart = await openCart(container, cartId, salesChannelIds)
  if (!(await viewOf(container, cart)).asked) {
    throw new ValidationError("international.residency_not_asked", { field: "residency" })
  }
  const record: ResidencyRecord = {
    turkish_citizen: answers.turkish_citizen,
    resident_in_turkey: answers.resident_in_turkey,
    declared_at: now.toISOString(),
  }
  await recordResidencyWorkflow(container).run({ input: { cart_id: cartId, record } })
  return cartResidencyView(container, cartId, salesChannelIds)
}
