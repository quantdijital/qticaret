import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MessageLocale } from "../../../lib/errors/messages"
import { DEFAULT_MESSAGE_LOCALE, messageLocaleOf } from "../../../lib/messaging/locale"
import type {
  AutomationCoupon,
  PriceDropVars,
  ReviewRequestVars,
  WelcomeVars,
  WinbackVars,
} from "../../../lib/messaging/templates"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../modules/marketing-automations"
import type MarketingAutomationsModuleService from "../../../modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { brandOf } from "../../messaging/brand"
import { productPathOf } from "../../messaging/loaders/stock"
import type { Loaded } from "../../messaging/loaders/types"
import { greetingIn, localeField, moneyOfMinor, personName } from "../../messaging/loaders/types"

type Container = Pick<MedusaContainer, "resolve">

/** The storefront's anchor for a product page's reviews (Atölye's `#degerlendirmeler`). */
export const REVIEWS_ANCHOR = "#degerlendirmeler"
/** Products a review request names at most. */
const REVIEW_ITEMS = 3

interface SendRow {
  id: string
  automation: string
  customer_id: string | null
  source_id: string
  facts: Record<string, unknown> | null
}

interface Person {
  email: string
  name: string | null
  locale: MessageLocale
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null)
const amount = (value: unknown): number | null => (typeof value === "number" ? value : null)

/** A customer's address, first name and language (their account's), or null. */
async function customerOf(container: Container, id: string | null): Promise<Person | null> {
  if (!id) {
    return null
  }
  const [customer] = await container
    .resolve(Modules.CUSTOMER)
    .listCustomers({ id }, { select: ["email", "first_name", "metadata"], take: 1 })
  return customer?.email
    ? {
        email: customer.email,
        name: personName(customer.first_name),
        locale: messageLocaleOf(customer.metadata),
      }
    : null
}

/**
 * The code of the promotion the shop picked, while it is active, has a
 * code and is not automatic; null otherwise (the e-mail then goes
 * without one rather than promising a dead code).
 */
export async function couponOf(
  container: Container,
  promotionId: string | null
): Promise<AutomationCoupon | null> {
  if (!promotionId) {
    return null
  }
  const [promotion] = await container
    .resolve(Modules.PROMOTION)
    .listPromotions(
      { id: promotionId },
      { select: ["id", "code", "status", "is_automatic"], take: 1 }
    )
  return promotion?.code && promotion.status === "active" && !promotion.is_automatic
    ? { code: promotion.code }
    : null
}

const homeOf = (storefrontUrl: string | null, locale: MessageLocale): string | null =>
  storefrontUrl ? `${storefrontUrl}${locale === DEFAULT_MESSAGE_LOCALE ? "" : `/${locale}`}` : null

async function productUrlOf(
  container: Container,
  productId: string,
  locale: MessageLocale,
  storefrontUrl: string | null
): Promise<string | null> {
  const path = storefrontUrl ? await productPathOf(container, productId, locale) : null
  return storefrontUrl && path ? `${storefrontUrl}${path}` : null
}

interface OrderRow {
  display_id: number
  email: string | null
  customer_id: string | null
  status?: string | null
  shipping_address: { first_name?: string | null } | null
  items: ({ product_id?: string | null; product_title?: string | null } | null)[] | null
  metadata?: Record<string, unknown> | null
}

async function loadReview(
  container: Container,
  row: SendRow,
  storefrontUrl: string | null
): Promise<Loaded<ReviewRequestVars> | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "display_id",
      "email",
      "customer_id",
      "status",
      "shipping_address.first_name",
      "items.product_id",
      "items.product_title",
      "metadata",
    ],
    filters: { id: row.source_id },
  })
  const order = data[0] as OrderRow | undefined
  if (!order?.email || order.status === "canceled") {
    return null
  }
  const locale = messageLocaleOf(order.metadata)
  const seen = new Set<string>()
  const items: ReviewRequestVars["items"] = []
  for (const item of order.items ?? []) {
    if (!item?.product_id || seen.has(item.product_id) || items.length >= REVIEW_ITEMS) {
      continue
    }
    seen.add(item.product_id)
    const url = await productUrlOf(container, item.product_id, locale, storefrontUrl)
    items.push({ title: item.product_title ?? "", url: url ? `${url}${REVIEWS_ANCHOR}` : null })
  }
  if (items.length === 0) {
    return null
  }
  return {
    vars: {
      customerName: personName(order.shipping_address?.first_name) ?? greetingIn(locale),
      orderNumber: String(order.display_id),
      items,
    },
    recipients: { email: order.email },
    receiverId: order.customer_id,
    resourceType: "automation_send",
    ...localeField(locale),
  }
}

async function loadPriceDrop(
  container: Container,
  row: SendRow,
  person: Person,
  storefrontUrl: string | null
): Promise<Loaded<PriceDropVars> | null> {
  const facts = row.facts ?? {}
  const variantId = text(facts["variant_id"])
  const before = amount(facts["before"])
  const now = amount(facts["now"])
  const currency = text(facts["currency"])
  if (!variantId || before === null || now === null) {
    return null
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["title", "product.id", "product.title", "product.variants.id"],
    filters: { id: variantId },
  })
  const variant = data[0] as
    | { title: string | null; product?: { id: string; title: string; variants?: unknown[] | null } }
    | undefined
  if (!variant?.product) {
    return null
  }
  return {
    vars: {
      customerName: person.name ?? greetingIn(person.locale),
      product: variant.product.title,
      variant: (variant.product.variants?.length ?? 0) > 1 ? variant.title : null,
      before: moneyOfMinor(before, currency),
      now: moneyOfMinor(now, currency),
      productUrl: await productUrlOf(container, variant.product.id, person.locale, storefrontUrl),
    },
    recipients: { email: person.email },
    receiverId: row.customer_id,
    resourceType: "automation_send",
    ...localeField(person.locale),
  }
}

/** The welcome's recipient: the member, or the subscriber's address from their consent. */
async function welcomePerson(container: Container, row: SendRow): Promise<Person | null> {
  const member = await customerOf(container, row.customer_id)
  if (member) {
    return member
  }
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const [consent] = await messaging.listMessageConsents(
    { id: row.source_id, status: "granted" },
    { select: ["id", "recipient_encrypted"], take: 1 }
  )
  const email = consent ? messaging.iysAddressOf(consent) : null
  return email ? { email, name: null, locale: DEFAULT_MESSAGE_LOCALE } : null
}

type AutomationVars = WelcomeVars | ReviewRequestVars | WinbackVars | PriceDropVars

/**
 * An automation e-mail's values (docs/27 M4), read from its send row:
 * what it is about and who gets it, the address decrypted only here, to
 * send. Null when what it was about is gone.
 */
export async function loadAutomationMessage(
  container: Container,
  sendId: string
): Promise<Loaded<AutomationVars> | null> {
  const [row] = (await container
    .resolve<MarketingAutomationsModuleService>(MARKETING_AUTOMATIONS_MODULE)
    .listAutomationSends({ id: sendId }, { take: 1 })) as SendRow[]
  if (!row) {
    return null
  }
  const { storefrontUrl } = await brandOf(container)
  if (row.automation === "review_request") {
    return loadReview(container, row, storefrontUrl)
  }
  const person =
    row.automation === "welcome"
      ? await welcomePerson(container, row)
      : await customerOf(container, row.customer_id)
  if (!person) {
    return null
  }
  if (row.automation === "price_drop") {
    return loadPriceDrop(container, row, person, storefrontUrl)
  }
  const vars: WelcomeVars | WinbackVars = {
    customerName: person.name ?? greetingIn(person.locale),
    shopUrl: homeOf(storefrontUrl, person.locale),
    coupon: await couponOf(container, text(row.facts?.["promotion_id"])),
  }
  return {
    vars,
    recipients: { email: person.email },
    receiverId: row.customer_id,
    resourceType: "automation_send",
    ...localeField(person.locale),
  }
}
