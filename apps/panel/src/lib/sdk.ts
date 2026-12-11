import Medusa from "@medusajs/js-sdk"
import { BUILD_TARGET, apiOrigin, appTokens } from "./connection"
import type { TokenStore } from "./app/tokens"

/**
 * The panel's API client.
 * - web: same origin as the backend (adr/0022 §4), the session cookie as
 *   credentials. No token is kept in the browser.
 * - app (adr/0094 Ek 2026-12-11): the chosen shop's backend, the app's
 *   access token as the bearer. The SDK reads it through its custom
 *   storage on every request (`tokens.accessToken()` refreshes one about
 *   to run out); a 401 is tried once more after a refresh. The SDK never
 *   writes the token: the app's sign-in trades it itself (`app-login.ts`).
 */
function appSdk(tokens: TokenStore): Medusa {
  const client = new Medusa({
    // No shop chosen yet: the guard sends to the entry screens before any call
    baseUrl: apiOrigin() || "https://shop.invalid",
    auth: {
      type: "jwt",
      jwtTokenStorageMethod: "custom",
      fetchCredentials: "omit",
      storage: {
        getItem: () => tokens.accessToken(),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    },
  })
  const base = client.client.fetch.bind(client.client)
  const retried: typeof base = async (input, init) => {
    const used = await tokens.accessToken()
    try {
      return await base(input, init)
    } catch (error) {
      const status = (error as { status?: unknown } | null)?.status
      if (status === 401 && used && (await tokens.afterRejected(used))) {
        return base(input, init)
      }
      throw error
    }
  }
  client.client.fetch = retried
  return client
}

export const sdk: Medusa =
  BUILD_TARGET === "app" && appTokens
    ? appSdk(appTokens)
    : new Medusa({
        baseUrl: window.location.origin,
        auth: { type: "session" },
      })
