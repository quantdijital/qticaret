import { z } from "@medusajs/framework/zod"
import type { Env } from "../env"

/**
 * What our Store route builds on the server for a hosted payment form
 * (adr/0026 §1): the buyer and the basket from the stored cart, the
 * shopper's address and where the form returns to. A hosted-form provider
 * reads it from the session's input `data` and blanks it in its output,
 * since a session's data is public (Store responses carry it).
 */

/** Set in the session's `context` by our route only: Medusa's own session route never sets it. */
export const HOSTED_CHECKOUT = "qt_hosted_checkout"

/** Whether a provider's session was started by our route (every provider of ours refuses others). */
export const startedByCheckout = (context: unknown): boolean =>
  (context as Record<string, unknown> | undefined)?.[HOSTED_CHECKOUT] === true

/** PayTR's hosted form: `pp_<identifier>_<id>` from medusa-config. */
export const PAYTR_PAYMENT_PROVIDER_ID = "pp_paytr_paytr"

/** iyzico's Checkout Form (F5 V9). */
export const IYZICO_PAYMENT_PROVIDER_ID = "pp_iyzico_iyzico"

/** Providers whose payments start from our route only. */
export const HOSTED_FORM_PROVIDERS = [
  PAYTR_PAYMENT_PROVIDER_ID,
  IYZICO_PAYMENT_PROVIDER_ID,
] as const

/** Bank transfer (F6, adr/0029): the order waits for the money. */
export const BANK_TRANSFER_PAYMENT_PROVIDER_ID = "pp_bank-transfer_bank-transfer"

/** Cash on delivery (F6, adr/0029): the courier collects at the door. */
export const COD_PAYMENT_PROVIDER_ID = "pp_cod_cod"

/** Ways to pay with no outside service (adr/0029); they start from our route too. */
export const OFFLINE_PROVIDERS = [
  BANK_TRANSFER_PAYMENT_PROVIDER_ID,
  COD_PAYMENT_PROVIDER_ID,
] as const

/** Every provider a storefront starts a payment with, through our route only. */
export const CHECKOUT_PROVIDERS = [...HOSTED_FORM_PROVIDERS, ...OFFLINE_PROVIDERS] as const

/**
 * Not a provider: a cart its gift cards or store credit pay in full starts
 * its "payment" so, with no session (F18, `startCreditCheckoutWorkflow`).
 */
export const CREDIT_CHECKOUT = "credit"

export const isHostedFormProvider = (providerId: string): boolean =>
  (HOSTED_FORM_PROVIDERS as readonly string[]).includes(providerId)

export const isOfflineProvider = (providerId: string): boolean =>
  (OFFLINE_PROVIDERS as readonly string[]).includes(providerId)

/** Every way to pay our route starts (hosted forms, bank transfer, cash on delivery). */
export const isCheckoutProvider = (providerId: string | null | undefined): boolean =>
  (CHECKOUT_PROVIDERS as readonly string[]).includes(providerId ?? "")

/** `pp_paytr_paytr` → `paytr`: the provider as the shop names it. */
export const providerName = (providerId: string): string =>
  providerId.replace(/^pp_/, "").replace(/_[^_]+$/, "")

/**
 * Where a hosted form may send the shopper back: an origin the storefront
 * is served from (`STORE_CORS`), never an address the request names
 * freely (an open redirect). No user info, no backslash (read differently
 * by browsers). The field of the first address refused.
 */
export function returnUrlProblem(
  urls: { success: string; failure: string },
  storeOrigins: readonly string[]
): "return_urls.success" | "return_urls.failure" | null {
  for (const name of ["success", "failure"] as const) {
    const url = new URL(urls[name])
    if (
      urls[name].includes("\\") ||
      url.username !== "" ||
      url.password !== "" ||
      !storeOrigins.includes(url.origin)
    ) {
      return `return_urls.${name}`
    }
  }
  return null
}

/** A Medusa payment session id, as our routes and providers take it. */
export const PAYMENT_SESSION_ID = /^payses_[0-9A-Z]{20,40}$/

const origins = (list: string) =>
  list
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "")

/**
 * The storefront's origins, and only those: on a developer's machine as
 * where the shop runs (the backend's payment test page is gone, adr/0028).
 */
export function returnOrigins(env: Pick<Env, "STORE_CORS">): string[] {
  return origins(env.STORE_CORS)
}

const text = (max: number) => z.string().trim().min(1).max(max)

/**
 * A control or format character (a NUL, a line break, a zero-width
 * space): none belongs in the buyer's address, which the provider's form
 * and the shipping label print as it is.
 */
const CONTROL_CHARACTER = /[\p{Cc}\p{Cf}]/u
const plain = (value: string) => !CONTROL_CHARACTER.test(value)
const line = (max: number) => text(max).refine(plain, "control_character")
const optionalLine = (max: number) =>
  z.string().trim().max(max).refine(plain, "control_character").nullish()

export const hostedCheckout = z.object({
  email: z.email().max(100),
  buyer: z.object({
    first_name: line(60),
    last_name: line(60),
    phone: line(20),
    address_1: line(200),
    address_2: optionalLine(200),
    city: line(60),
    province: optionalLine(60),
    postal_code: optionalLine(10),
    country_code: z.string().length(2),
  }),
  ip: text(45),
  return_urls: z.object({ success: z.url(), failure: z.url() }),
  basket: z
    .array(
      z.object({
        id: text(64),
        kind: z.enum(["item", "shipping"]),
        name: text(255),
        quantity: z.number().int().positive(),
        // Kuruş, for the line's whole quantity
        amount: z.number().int().positive(),
        // False: an item nothing ships for, a digital or service line (adr/0076 §6); absent: shipped
        ships: z.boolean().optional(),
      })
    )
    .min(1),
})

export type HostedCheckout = z.infer<typeof hostedCheckout>

/** The storefront's origins (`STORE_CORS`); the first is where a shopper with nowhere else to go is sent. */
export const storeOrigins = (env: Pick<Env, "STORE_CORS">): string[] => origins(env.STORE_CORS)
