import type { Capabilities, MarketplaceAdapter, ResolvedAccount } from "../adapter"
import { ValidationError } from "../../errors"
import { fetchN11CategoryAttributes, fetchN11CategoryTree } from "./catalog"
import { n11Api } from "./client"
import type { N11Api } from "./client"
import { n11CredentialsOf } from "./credentials"
import { fetchN11Orders, getN11Order } from "./orders"

/**
 * N11 on the shared contract, its read half (S1; docs/entegrasyonlar/
 * pazaryeri-standardi.md §1, §6). Every value below is from
 * developer.n11.com (2026-12-01):
 * - its own listings or a catalogue match (catalogId/barcode), approval,
 *   tasks of at most 1000 SKUs, the stock code as the key;
 * - the brand is attribute 1, free text; no brand search;
 * - no order webhook (polling by `lastModifiedDate`), one status per call;
 * - no test environment;
 * - shipping: N11's contracted carriers only (campaign code). Sending the
 *   shop's own carrier's tracking number has no REST endpoint; SOAP
 *   `MakeOrderItemShipment` is in the WSDL, undocumented and unverified.
 *   No label (ZPL/PDF) either;
 * - invoice link, claims and questions are SOAP only: `none` until a SOAP
 *   client is written and verified.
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
  return {
    key: "n11",
    capabilities: () => ({ ...N11_CAPABILITIES }),
    checkAccount: async () => ({ status: await api.checkCredentials(credentials) }),
    listCategories: () => fetchN11CategoryTree(api, credentials),
    categoryAttributes: (_market, categoryId) =>
      fetchN11CategoryAttributes(api, credentials, categoryId),
    fetchOrders: (_market, window) => fetchN11Orders(api, credentials, window),
    getOrder: (_market, orderNumber) => getN11Order(api, credentials, orderNumber),
    rateLimits: Object.entries(api.limits).map(([group, perMinute]) => ({ group, perMinute })),
  }
}
