import { trendyolApi, trendyolCredentialsOf } from "../../marketplaces/trendyol"
import type { AccountDetails } from "../account-check"
import type { IntegrationHealthCheck } from "./health"

/**
 * Trendyol with the shop's stored account (adr/0092 §6): the seller's
 * addresses, a read the key and seller number decide. No account stored
 * is `not_configured`.
 */
export function trendyolHealthCheck(
  readAccount: () => Promise<AccountDetails | null>
): IntegrationHealthCheck {
  return {
    id: "trendyol",
    kind: "marketplace",
    check: async (signal) => {
      const credentials = trendyolCredentialsOf(await readAccount())
      if (!credentials) {
        return { status: "not_configured" }
      }
      const result = await trendyolApi().checkCredentials(credentials, { signal })
      return result === "valid" ? { status: "ok" } : { status: "down", reason: "auth_failed" }
    },
  }
}
