import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"

/**
 * adr/0061 Ek C19 L2: the plan guard sits on `/admin` (routes.unit.spec.ts)
 * and the storefront's checkout (`refuseSuspendedCheckout`); a route
 * elsewhere is reached without either. Every such route the app serves has
 * its decision written here, so a new one fails until someone decides:
 *
 * - `checks`: the handler asks `planModeFor` itself (its test says how)
 * - `open`: it must work in any status: a provider's callback (§5.5), the
 *   control plane's document (the way a restriction is lifted), a
 *   shopper's legal right (unsubscribing, a consent), or development only
 */

type Decision = "checks" | "open"

const DECISIONS: Record<string, Decision> = {
  // A shopper's double opt-in for a consent and a stock alert: their own request
  "GET /consents/confirm": "open",
  "POST /consents/confirm": "open",
  "GET /stock-alerts/confirm": "open",
  "POST /stock-alerts/confirm": "open",
  // Unsubscribing is the shopper's right whatever the shop's plan (İYS)
  "GET /unsubscribe": "open",
  "POST /unsubscribe": "open",
  // A staff member's own summary e-mail turned off from its link: a way out stays open
  "GET /summary-email/off": "open",
  "POST /summary-email/off": "open",
  // docs/27 M5: a sent e-mail's pixel and links; a link must lead on whatever the plan
  "GET /email-track/open": "open",
  "GET /email-track/click": "open",
  // T-P7b: an issued invoice's link the marketplace keeps for its buyer; a tax document
  // already made stays readable whatever the plan (as BirFatura's pull, adr/0072)
  "GET /marketplace-invoices/:token": "open",
  // Development only (its own guard)
  "GET /dev/storefront-key": "open",
  // A suspended shop's feeds answer 503 (Ek C19 L1)
  "GET /feeds/:token/:target": "checks",
  // A restricted or suspended shop connects no Google account (Ek C19 L2)
  "GET /google/callback": "checks",
  // The control plane's document: the only way a restriction is lifted
  "POST /hooks/control-plane/plan": "open",
  // A platform support session (adr/0061 Ek "Destek erişimi"): a suspended shop is where
  // support is needed most; once in, its writes meet the plan guard on /admin like anyone's
  "POST /auth/support-access": "open",
  // The staff app's sign-in, refresh and sign-out (adr/0094 Ek 2026-12-11): the panel's own
  // sign-in is open in any status too; once in, the app's calls meet the plan guard on /admin
  "POST /auth/app-session": "open",
  "POST /auth/app-refresh": "open",
  "DELETE /auth/app-session": "open",
  // The one-step sign-in (adr/0094 Ek 2026-12-11b): the control plane's signed ask and the
  // app's handoff, a sign-in as the two above; once in, the app meets the plan guard on /admin
  "POST /internal/control-plane/app-sign-in": "open",
  "POST /auth/app-handoff": "open",
  // Payment, shipping and mail providers' callbacks settle what already started (§5.5)
  "POST /hooks/iyzico/callback": "open",
  "POST /hooks/paytr": "open",
  "POST /hooks/resend": "open",
  // adr/0036 Ek 2026-12-11: the same Resend reports, handed on by the control plane;
  // a suspended shop must still stop mailing bounced and complaining addresses
  "POST /hooks/control-plane/resend-report": "open",
  // adr/0072: BirFatura invoicing sales already made; issuing the tax document is a
  // legal duty (VUK) that outlives a plan suspension, so its pull stays open
  "POST /hooks/birfatura/api/orderStatus": "open",
  "POST /hooks/birfatura/api/paymentMethods": "open",
  "POST /hooks/birfatura/api/orders": "open",
  "POST /hooks/birfatura/api/orderCargoUpdate": "open",
  "POST /hooks/birfatura/api/invoiceLinkUpdate": "open",
}

const API = join(__dirname, "../../../api")
// `/admin` has its own inventory; `/store` has its own too (store-writes.unit.spec.ts:
// what a suspended shop refuses there)
const COVERED_ELSEWHERE = new Set(["admin", "store"])
const HANDLER = /^export (?:async function|function|const|let) (GET|POST|PUT|PATCH|DELETE)\b/gm

function routesOutsideAdmin(): Map<string, string> {
  const found = new Map<string, string>()
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        if (dir === API && COVERED_ELSEWHERE.has(name)) {
          continue
        }
        walk(path)
      } else if (name === "route.ts") {
        const route = `/${relative(API, dir)}`.replace(/\[(\w+)\]/g, ":$1")
        const source = readFileSync(path, "utf8")
        for (const [, method = ""] of source.matchAll(HANDLER)) {
          found.set(`${method} ${route}`, source)
        }
      }
    }
  }
  walk(API)
  return found
}

describe("routes outside /admin and the plan (Ek C19 L2)", () => {
  const routes = routesOutsideAdmin()

  it("finds them", () => {
    expect(routes.size).toBeGreaterThanOrEqual(Object.keys(DECISIONS).length)
  })

  it("has a decision for every one, and none for a route that is gone", () => {
    expect([...routes.keys()].filter((route) => !(route in DECISIONS)).sort()).toEqual([])
    expect(Object.keys(DECISIONS).filter((route) => !routes.has(route))).toEqual([])
  })

  it("asks the plan in each route that says it does", () => {
    const silent = Object.entries(DECISIONS)
      .filter(([, decision]) => decision === "checks")
      .filter(([route]) => !/\bplanModeFor\(/.test(routes.get(route) ?? ""))
      .map(([route]) => route)
    expect(silent).toEqual([])
  })
})
