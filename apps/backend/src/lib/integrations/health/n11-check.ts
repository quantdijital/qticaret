import { n11Api, n11CredentialsOf } from "../../marketplaces/n11"
import type { AccountDetails } from "../account-check"
import type { IntegrationHealthCheck } from "./health"

/**
 * N11 with the shop's stored account: one package of the order list, a
 * read the key and secret decide. No account stored, or the package
 * without `marketplaces.n11`, is `not_configured`: nobody is asked.
 */
export function n11HealthCheck(
  readAccount: () => Promise<AccountDetails | null>,
  isEnabled: () => Promise<boolean>
): IntegrationHealthCheck {
  return {
    id: "n11",
    kind: "marketplace",
    check: async (signal) => {
      if (!(await isEnabled())) {
        return { status: "not_configured" }
      }
      const credentials = n11CredentialsOf(await readAccount())
      if (!credentials) {
        return { status: "not_configured" }
      }
      const result = await n11Api().checkCredentials(credentials, { signal })
      return result === "valid" ? { status: "ok" } : { status: "down", reason: "auth_failed" }
    },
  }
}
