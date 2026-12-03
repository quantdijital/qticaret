import type { Capabilities, MarketplaceAdapter, ResolvedAccount } from "../adapter"
import { ValidationError } from "../../errors"
import { fetchN11CategoryAttributes, fetchN11CategoryTree } from "./catalog"
import { n11Api } from "./client"
import type { N11Api } from "./client"
import { n11CredentialsOf, n11ListingDefaultsOf } from "./credentials"
import { n11Fulfillment } from "./fulfillment"
import { N11_LISTING_RULES, n11Listings } from "./listings"
import { fetchN11Orders, getN11Order, getN11OrderPackages } from "./orders"
import { n11StockPrice } from "./stock-price"
import { readN11Products } from "./products"
import { pollN11Task } from "./tasks"

/**
 * N11 on the shared contract, over REST only (owner's decision,
 * 2026-12-02: no SOAP; docs/entegrasyonlar/pazaryeri-standardi.md §1, §6).
 * Every value below is from developer.n11.com (2026-12-01):
 * - its own listings or a catalogue match (catalogId/barcode), approval,
 *   tasks of at most 1000 SKUs, the stock code as the key (`listings.ts`;
 *   our barcode is sent as N11's stock code);
 * - stock and price as a task (`stock-price.ts`), read back like a product
 *   task (`tasks.ts`);
 * - the brand is attribute 1, free text; no brand search;
 * - no order webhook (polling by `lastModifiedDate`), 15 days, pages of 100;
 * - shipping: N11's contracted carriers only (campaign code); the one REST
 *   package status is Picking (`fulfillment.ts`). No own carrier, no label,
 *   no invoiced status;
 * - invoice link, claims and questions are SOAP only: done in N11's panel,
 *   `none` here;
 * - no test environment.
 */
export const N11_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  listing: "both",
  listingApproval: true,
  listingMode: "batch",
  listingKey: "stock_code",
  categoryTree: true,
  brands: "free_text",
  maxVariantAxes: null,
  // The product upload takes a quantity up to 999,999
  maxStock: 999_999,
  auth: "static_key",
  orderWebhook: "none",
  // Sorted by the last change, but whether the date window filters on it is unconfirmed (F16)
  orderQueryByUpdate: false,
  orderHistoryDays: 15,
  marketplaceLabel: false,
  ownCarrier: "none",
  packageInvoiced: false,
  invoice: "none",
  claims: "none",
  questions: false,
  currencies: ["TRY"],
  languages: ["tr"],
  sandbox: false,
})

export function createN11Adapter(
  account: ResolvedAccount,
  api: N11Api = n11Api()
): MarketplaceAdapter {
  const credentials = n11CredentialsOf(account)
  if (!credentials) {
    throw new ValidationError("marketplaces.n11_not_connected")
  }
  const listings = n11Listings(api, credentials, n11ListingDefaultsOf(account))
  const stockPrice = n11StockPrice(api, credentials)
  const fulfillment = n11Fulfillment(api, credentials)
  return {
    key: "n11",
    capabilities: () => ({ ...N11_CAPABILITIES }),
    checkAccount: async () => ({ status: await api.checkCredentials(credentials) }),
    listCategories: () => fetchN11CategoryTree(api, credentials),
    categoryAttributes: (_market, categoryId) =>
      fetchN11CategoryAttributes(api, credentials, categoryId),
    listingRules: N11_LISTING_RULES,
    pushListings: (_market, items) => listings.push(items),
    pollListings: (_market, ref) => pollN11Task(api, credentials, ref),
    readListings: (_market, query) => listings.read(query),
    readRemoteProducts: (_market, query) => readN11Products(api, credentials, query),
    pushStockPrice: (_market, items) => stockPrice.push(items),
    pollStockPrice: (_market, ref) => pollN11Task(api, credentials, ref),
    fetchOrders: (_market, window) => fetchN11Orders(api, credentials, window),
    getOrder: (_market, orderNumber) => getN11Order(api, credentials, orderNumber),
    getOrderPackages: (_market, orderNumber) => getN11OrderPackages(api, credentials, orderNumber),
    acknowledge: (_market, pkg) => fulfillment.acknowledge(pkg),
    rateLimits: Object.entries(api.limits).map(([group, perMinute]) => ({ group, perMinute })),
  }
}
