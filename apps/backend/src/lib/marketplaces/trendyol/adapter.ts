import type { Capabilities, MarketplaceAdapter, ResolvedAccount } from "../adapter"
import { ValidationError } from "../../errors"
import { fetchCategoryAttributes, fetchCategoryTree } from "./catalog"
import { trendyolApi } from "./client"
import type { TrendyolApi } from "./client"
import { trendyolCredentialsOf } from "./credentials"
import { TRENDYOL_LISTING_RULES, trendyolListings } from "./listings"
import { trendyolOrders } from "./orders"
import { trendyolStockPrice } from "./stock-price"

/**
 * Trendyol on the shared contract (docs/entegrasyonlar/pazaryeri-
 * standardi.md §2): its own listings with approval, batches, the barcode as
 * the key, Trendyol's carrier label or the shop's own with its tracking
 * number. The reads of S1, the listings of T-P3 (`listings.ts`) and the order reads of T-P5 (`orders.ts`) and the stock and price of T-P4 (`stock-price.ts`) are here; fulfilment (T-P7) adds
 * their methods.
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
  invoice: "link",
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
  return {
    key: "trendyol",
    listingRules: TRENDYOL_LISTING_RULES,
    pushListings: (_market, items) => listings.push(items),
    pollListings: (_market, ref) => listings.poll(ref),
    readListings: (_market, query) => listings.read(query),
    pushStockPrice: (_market, items) => stockPrice.push(items),
    // A stock-price batch is read where a listing batch is (D, F16)
    pollStockPrice: (_market, ref) => listings.poll(ref),
    searchBrands: (_market, query) => listings.brands(query),
    fetchOrders: (_market, window) => orders.fetchOrders(window),
    getOrder: (_market, orderNumber) => orders.getOrder(orderNumber),
    getOrderPackages: (_market, orderNumber) => orders.getOrderPackages(orderNumber),
    capabilities: () => ({ ...TRENDYOL_CAPABILITIES }),
    checkAccount: async () => ({ status: await api.checkCredentials(credentials) }),
    listCategories: () => fetchCategoryTree(api, credentials),
    categoryAttributes: (_market, categoryId) =>
      fetchCategoryAttributes(api, credentials, categoryId),
    rateLimits: Object.entries(api.limits).map(([group, perMinute]) => ({ group, perMinute })),
  }
}
