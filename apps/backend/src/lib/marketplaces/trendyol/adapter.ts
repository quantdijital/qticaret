import type { Capabilities, MarketplaceAdapter, ResolvedAccount } from "../adapter"
import { ValidationError } from "../../errors"
import { fetchCategoryAttributes, fetchCategoryTree } from "./catalog"
import { trendyolClaims } from "./claims"
import { trendyolApi } from "./client"
import type { TrendyolApi } from "./client"
import { trendyolCredentialsOf } from "./credentials"
import { trendyolFulfillment } from "./fulfillment"
import { TRENDYOL_LISTING_RULES, trendyolListings } from "./listings"
import { trendyolOrders } from "./orders"
import { readTrendyolProducts } from "./products"
import { trendyolQuestions } from "./qna"
import { trendyolSettlements } from "./settlements"
import { trendyolStockPrice } from "./stock-price"

/**
 * Trendyol on the shared contract (docs/entegrasyonlar/pazaryeri-
 * standardi.md §2): its own listings with approval, batches, the barcode as
 * the key, Trendyol's carrier label or the shop's own with its tracking
 * number. The reads of S1, the listings of T-P3 (`listings.ts`) and the order reads of T-P5 (`orders.ts`) and the stock and price of T-P4 (`stock-price.ts`) and the package writes of T-P7a (`fulfillment.ts`:
 * Picking, Invoiced, the own carrier's tracking number, the common label)
 * are here.
 */
export const TRENDYOL_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  listing: "own",
  listingApproval: true,
  listingMode: "batch",
  listingKey: "barcode",
  categoryTree: true,
  brands: "lookup",
  maxVariantAxes: null,
  maxStock: 20_000,
  auth: "static_key",
  orderWebhook: "shared_key",
  // To be confirmed on the real API (T-P5)
  orderQueryByUpdate: true,
  orderHistoryDays: 30,
  marketplaceLabel: true,
  ownCarrier: "with_tracking",
  // A link (seller-invoice-links) or the PDF itself (seller-invoice-file), T-P7b
  invoice: "link_file",
  claims: "approve_reject",
  questions: true,
  currencies: ["TRY"],
  languages: ["tr"],
  sandbox: true,
})

export function createTrendyolAdapter(
  account: ResolvedAccount,
  api: TrendyolApi = trendyolApi()
): MarketplaceAdapter {
  const credentials = trendyolCredentialsOf(account)
  if (!credentials) {
    throw new ValidationError("marketplaces.trendyol_not_connected")
  }
  const listings = trendyolListings(api, credentials)
  const orders = trendyolOrders(api, credentials)
  const stockPrice = trendyolStockPrice(api, credentials)
  const fulfillment = trendyolFulfillment(api, credentials)
  const claims = trendyolClaims(api, credentials)
  const qna = trendyolQuestions(api, credentials)
  const settlements = trendyolSettlements(api, credentials)
  return {
    key: "trendyol",
    listingRules: TRENDYOL_LISTING_RULES,
    pushListings: (_market, items) => listings.push(items),
    pollListings: (_market, ref) => listings.poll(ref),
    readListings: (_market, query) => listings.read(query),
    readRemoteProducts: (_market, query) => readTrendyolProducts(api, credentials, query),
    pushStockPrice: (_market, items) => stockPrice.push(items),
    // A stock-price batch is read where a listing batch is (D, F16)
    pollStockPrice: (_market, ref) => listings.poll(ref),
    searchBrands: (_market, query) => listings.brands(query),
    fetchOrders: (_market, window) => orders.fetchOrders(window),
    getOrder: (_market, orderNumber) => orders.getOrder(orderNumber),
    getOrderPackages: (_market, orderNumber) => orders.getOrderPackages(orderNumber),
    acknowledge: (_market, pkg) => fulfillment.acknowledge(pkg),
    markInvoiced: (_market, pkg, invoiceNumber) => fulfillment.markInvoiced(pkg, invoiceNumber),
    sendInvoice: (_market, pkg, invoice) => fulfillment.sendInvoice(pkg, invoice),
    setTracking: (_market, pkg, _carrier, trackingNo) => fulfillment.setTracking(pkg, trackingNo),
    marketplaceLabel: (_market, _pkg, trackingNo) => fulfillment.label(trackingNo),
    // T-P8: the seller cancel and the claims (`claims.ts`)
    cancelLines: (_market, pkg, lines, reason) => claims.unsupplied(pkg, lines, reason),
    fetchClaims: (_market, window) => claims.fetchClaims(window),
    getClaim: (_market, claimId) => claims.getClaim(claimId),
    claimRejectReasons: () => claims.rejectReasons(),
    decideClaim: (_market, claimId, decision) => claims.decide(claimId, decision),
    fetchQuestions: (_market, window) => qna.fetch(window),
    fetchQuestion: (_market, remoteId) => qna.one(remoteId),
    answerQuestion: (_market, remoteId, text) => qna.answer(remoteId, text),
    fetchSettlements: (_market, window) => settlements(window),
    capabilities: () => ({ ...TRENDYOL_CAPABILITIES }),
    checkAccount: async () => ({ status: await api.checkCredentials(credentials) }),
    listCategories: () => fetchCategoryTree(api, credentials),
    categoryAttributes: (_market, categoryId) =>
      fetchCategoryAttributes(api, credentials, categoryId),
    rateLimits: Object.entries(api.limits).map(([group, perMinute]) => ({ group, perMinute })),
  }
}
