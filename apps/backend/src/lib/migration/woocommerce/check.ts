import { z } from "@medusajs/framework/zod"
import { ProviderError } from "../../errors"
import { WOOCOMMERCE_CHECK_BYTES, createWooCommerceApi } from "./client"
import type { WooCommerceApi, WooCommerceApiOptions } from "./client"
import type { WooCommerceCredentials } from "./credentials"

/**
 * What the owner's key reaches at the old site (adr/0027 §4): the shop's
 * currency (WooCommerce's settings, a manager's right), a record each of
 * its orders and customers (what a move reads), and the site's name from
 * WordPress's index when it gives it. WooCommerce's version is left out:
 * only `system_status` says it, and that call tests the server's own
 * outgoing connections, slow on a shared host.
 */

export interface WooCommerceShop {
  /** The site's name; null when WordPress's index is closed or bent. */
  name: string | null
  /** ISO 4217, as WooCommerce's settings hold it. */
  currency: string
  orders: number | null
  customers: number | null
}

const Currency = z.looseObject({ code: z.string().regex(/^[A-Z]{3}$/) })
const Index = z.looseObject({ name: z.string().max(500).optional() })
// One record, its id only: the check reads nothing of a person
const Ids = z.array(z.looseObject({ id: z.number().int().nonnegative() })).max(1)
const ONE = { per_page: 1, _fields: "id" }

// WordPress writes `&amp;` and its kin in a site's name; a name is plain text here
const plainName = (value: string | undefined): string | null => {
  const text = (value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
  return text === "" ? null : text
}

export async function readWooCommerceShop(
  api: WooCommerceApi,
  signal?: AbortSignal
): Promise<WooCommerceShop> {
  // A check reads a few small answers: a big one is refused early (security review M3)
  const read = { maxBytes: WOOCOMMERCE_CHECK_BYTES, ...(signal ? { signal } : {}) }
  const currency = await api.get(["data", "currencies", "current"], Currency, read)
  const orders = await api.get(["orders"], Ids, { ...read, query: ONE })
  const customers = await api.get(["customers"], Ids, { ...read, query: ONE })
  let name: string | null = null
  try {
    const index = await api.index(Index, read)
    name = plainName(index.name)
  } catch (error) {
    // A closed index (a security plugin) says nothing of the key
    if (!(error instanceof ProviderError) || error.providerCode === "aborted") {
      throw error
    }
  }
  return { name, currency: currency.data.code, orders: orders.total, customers: customers.total }
}

const SECRET_FAULTS = new Set(["woocommerce.key_refused", "woocommerce.key_cannot_read"])
// A private address is no verdict: it reads as unreachable, as a name that does not resolve
const SITE_FAULTS = new Set([
  "woocommerce.site_url_invalid",
  "woocommerce.site_redirects",
  "woocommerce.not_found",
])

/**
 * The account's verdict: a refused key or one that cannot read is the
 * key's fault; an address that is not a site's (`wooCommerceSiteUrl`),
 * redirects or has no WooCommerce API is the address's. One the transport
 * will not reach (private, loopback) is thrown as unreachable, as a name
 * that does not resolve: the verdict must not tell internal names apart. Anything else says nothing of either
 * and is thrown (`unreachable` or `failed` at `checkAccount`).
 */
export async function checkWooCommerce(
  credentials: WooCommerceCredentials,
  signal: AbortSignal,
  options: Omit<WooCommerceApiOptions, "patient"> = {}
): Promise<"valid" | "merchant_invalid" | "secret_invalid"> {
  try {
    // A person waits at the panel: a refusal is not waited out
    await readWooCommerceShop(
      createWooCommerceApi(credentials, { ...options, patient: false }),
      signal
    )
    return "valid"
  } catch (error) {
    if (error instanceof ProviderError) {
      if (SECRET_FAULTS.has(error.providerCode)) {
        return "secret_invalid"
      }
      if (SITE_FAULTS.has(error.providerCode)) {
        return "merchant_invalid"
      }
    }
    throw error
  }
}
