import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { BACK_IN_STOCK_MODULE } from "../../modules/back-in-stock"
import { customerBookingTravelers } from "../booking/traveler-requests"
import { campaignMessagesFor } from "../campaigns/customer-data"
import { engagementsFor } from "../email-metrics/customer-data"
import { contactMessagesFor } from "../contact/customer-data"
import { exportedItems } from "../gift-cards/kvkk"
import { paymentLinksFor } from "../payment-links/retention"
import { wholesaleDataFor } from "../wholesale/customer-data"
import type BackInStockModuleService from "../../modules/back-in-stock/service"
import { LEGAL_MODULE } from "../../modules/legal"
import type LegalModuleService from "../../modules/legal/service"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"
import { PRODUCT_QA_MODULE } from "../../modules/product-qa"
import type ProductQaModuleService from "../../modules/product-qa/service"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { LEGACY_ORDER_EXPORT_FIELDS } from "../../lib/migration/legacy-order"
import { exportedLegacyDetail } from "../../lib/migration/legacy-order-rules"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import { RETURN_REQUESTS_MODULE } from "../../modules/return-requests"
import type ReturnRequestsModuleService from "../../modules/return-requests/service"
import { WISHLIST_MODULE } from "../../modules/wishlist"
import type WishlistModuleService from "../../modules/wishlist/service"

type Container = Pick<MedusaContainer, "resolve">

const ADDRESS = [
  "first_name",
  "last_name",
  "company",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
]

const iso = (value: unknown): string | null =>
  value instanceof Date || typeof value === "string" ? new Date(value).toISOString() : null

/**
 * Everything the shop keeps of one customer (F13.5, adr/0041 §6), as the
 * answer to their request for a copy: their profile and addresses, invoice
 * identity (the tax number's last four digits), orders, consents and the
 * contracts' acceptance, messages sent, returns, reviews, questions, stock
 * alerts, saved products, their wholesale account and the travelers they
 * named for dated products (the number masked). Sections are named
 * in Turkish: the file is theirs to read.
 */
export async function customerData(container: Container, customerId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: customers } = await query.graph({
    entity: "customer",
    fields: [
      "id",
      "email",
      "first_name",
      "last_name",
      "company_name",
      "phone",
      "has_account",
      "created_at",
      ...ADDRESS.map((field) => `addresses.${field}`),
      "billing_profile.type",
      "billing_profile.legal_name",
      "billing_profile.tax_office",
      "billing_profile.tax_id_kind",
      "billing_profile.tax_id_last4",
    ],
    filters: { id: customerId },
  })
  const customer = customers[0] as
    | (Record<string, unknown> & {
        addresses?: unknown[]
        billing_profile?: Record<string, unknown> | null
      })
    | undefined
  if (!customer) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "customers.unknown")
  }
  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "created_at",
      "status",
      "email",
      "currency_code",
      "total",
      "items.title",
      "items.variant_title",
      "items.quantity",
      "items.total",
      // A gift line's recipient and the buyer's words (adr/0025 Ek 2026-11-03)
      "items.metadata",
      ...ADDRESS.map((field) => `shipping_address.${field}`),
      ...ADDRESS.map((field) => `billing_address.${field}`),
    ],
    filters: { customer_id: customerId },
  })
  const orderIds = (orders as { id: string }[]).map((order) => order.id)
  const legal = container.resolve<LegalModuleService>(LEGAL_MODULE)
  const byCustomer = { customer_id: customerId }
  const [
    answers,
    consents,
    legalConsents,
    returns,
    reviews,
    questions,
    alerts,
    saved,
    sent,
    legacy,
  ] = await Promise.all([
    // Their answers to others' questions, deleted ones too (adr/0037 Ek 2026-11-27)
    container.resolve<ProductQaModuleService>(PRODUCT_QA_MODULE).listProductAnswers(byCustomer, {
      select: ["product_id", "question_id", "body", "status", "created_at"],
      withDeleted: true,
    }),
    container.resolve<MessagingModuleService>(MESSAGING_MODULE).listMessageConsents(byCustomer, {
      select: ["channel", "status", "recipient_masked", "updated_at"],
    }),
    orderIds.length ? legal.listLegalConsents({ order_id: orderIds }) : [],
    container
      .resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
      .listReturnRequests(byCustomer, {
        select: ["order_id", "kind", "status", "reason", "note", "created_at"],
      }),
    container
      .resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
      .listProductReviews(byCustomer, {
        select: ["product_id", "rating", "title", "body", "status", "created_at"],
      }),
    container
      .resolve<ProductQaModuleService>(PRODUCT_QA_MODULE)
      // Deleted ones too: still held, and the shop may bring one back
      .listProductQuestions(byCustomer, {
        select: ["product_id", "body", "status", "created_at"],
        withDeleted: true,
      }),
    container.resolve<BackInStockModuleService>(BACK_IN_STOCK_MODULE).listStockAlerts(byCustomer, {
      select: ["product_id", "variant_id", "email_masked", "status", "created_at"],
    }),
    container
      .resolve<WishlistModuleService>(WISHLIST_MODULE)
      .listWishlistItems(byCustomer, { select: ["product_id", "variant_id", "created_at"] }),
    query
      .graph({
        entity: "notification",
        fields: ["to", "channel", "template", "status", "created_at"],
        filters: { receiver_id: customerId },
      })
      .then(({ data }) => data as Record<string, unknown>[]),
    // Theirs by the account, and by their address where bound to nobody (a guest's on the old platform)
    container.resolve<MigrationModuleService>(MIGRATION_MODULE).listLegacyOrders(
      typeof customer["email"] === "string" && customer["email"] !== ""
        ? {
            $or: [byCustomer, { email: customer["email"].trim().toLowerCase(), customer_id: null }],
          }
        : byCustomer,
      { select: [...LEGACY_ORDER_EXPORT_FIELDS], take: null }
    ),
  ])
  const email = typeof customer["email"] === "string" ? customer["email"] : ""
  // A booking request may carry a phone only (adr/0076 Ek 2026-11-23): the profile's phone finds it
  const phone = typeof customer["phone"] === "string" ? customer["phone"] : ""
  const contact = await contactMessagesFor(
    container,
    customerId,
    [email, phone].filter((value) => value !== "")
  )
  const campaigns = await campaignMessagesFor(container, customerId, email ? [email] : [])
  const paymentLinks = await paymentLinksFor(container, customerId, email ? [email] : [])
  const wholesale = await wholesaleDataFor(container, customerId, email ? [email] : [], orderIds)
  // adr/0076 Ek D6b: the travelers they entered at checkout, the number masked
  const travelers = await customerBookingTravelers(container, customerId)
  // The photos they put on reviews (adr/0037 §4 Ek 2026-11-04), by their addresses
  const reviewPhotos = await container
    .resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
    .listReviewImages(byCustomer, {
      select: ["product_id", "review_id", "url", "created_at"],
    })
  const { addresses, billing_profile: billing, ...profile } = customer
  return {
    hazırlanma: new Date().toISOString(),
    müşteri: profile,
    adresler: addresses ?? [],
    fatura_bilgisi: billing ?? null,
    siparişler: (orders as Record<string, unknown>[]).map((order) => ({
      ...order,
      items: exportedItems(order["items"]),
    })),
    // Staff-only notes stay out (owner's decision 2026-12-04); erasure clears them
    önceki_platform_siparişleri: legacy.map((order) => ({
      ...order,
      lines: order.lines["lines"],
      detail: exportedLegacyDetail(order.detail),
    })),
    ileti_izinleri: consents,
    sözleşme_onayları: legalConsents.map((consent) => ({
      sipariş: consent.order_id,
      onay_zamanı: iso(consent.given_at),
      ip_adresi: legal.ipOf(consent),
      belgeler: consent.documents,
    })),
    iade_talepleri: returns,
    yorumlar: reviews,
    yorum_fotoğrafları: reviewPhotos,
    sorular: questions,
    soru_cevapları: answers,
    stok_bildirimleri: alerts,
    favoriler: saved,
    iletişim_mesajları: contact,
    gönderilen_iletiler: sent,
    // adr/0050 §8: the bulk messages that went to them
    toplu_iletiler: campaigns,
    // docs/27 M5: their opens and clicks, kept only with their consent to it
    e_posta_etkileşimleri: await engagementsFor(container, email ? [email] : []),
    // adr/0051: the payment links staff made for them
    ödeme_bağlantıları: paymentLinks,
    // ADR-0068 §10: their wholesale account, if they are or were a wholesaler
    toptan_hesap: wholesale,
    // adr/0076 §7: the travelers they named for dated products
    katılımcılar: travelers,
  }
}
