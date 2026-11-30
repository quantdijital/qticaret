import type { ExecArgs } from "@medusajs/framework/types"
import { tenantResultLine } from "@qticaret/types/control-plane"
import type { StorefrontKeyResult } from "@qticaret/types/control-plane"
import {
  LOCAL_STOREFRONT_KEY_TITLE,
  defaultSalesChannelIdOf,
  ensureChannelOnlyKey,
} from "../lib/storefront/publishable-key"

/**
 * Usage: pnpm --filter @qticaret/backend tenant:storefront-key
 *
 * The publishable key of the shop's own storefront (F16, docs/08 "Vitrin
 * imajı"): titled "Vitrin", linked to the store's default sales channel
 * only, made on the first run and the same one after. A "Vitrin" key on
 * other channels (one the staff made) is never reused nor widened
 * (`ensureChannelOnlyKey`, security review M1). The control plane's provisioner
 * runs it after bootstrap-tenant and writes the key to the storefront's
 * env as `STOREFRONT_PUBLISHABLE_KEY`. Prints one result line
 * (`QT_TENANT_RESULT {"status":"ready","publishable_key":"pk_…"}`); a
 * store without a default sales channel prints `no_sales_channel` and
 * exits 0. A failure prints none and exits non-zero.
 */
export default async function storefrontKey({ container }: ExecArgs): Promise<void> {
  const channel = await defaultSalesChannelIdOf(container)
  let result: StorefrontKeyResult
  if (!channel) {
    result = { status: "no_sales_channel" }
  } else {
    const key = await ensureChannelOnlyKey(container, LOCAL_STOREFRONT_KEY_TITLE, channel)
    if (!key.token) {
      throw new Error("the storefront's publishable key has no token")
    }
    result = { status: "ready", publishable_key: key.token }
  }
  process.stdout.write(`${tenantResultLine(result)}\n`)
}
