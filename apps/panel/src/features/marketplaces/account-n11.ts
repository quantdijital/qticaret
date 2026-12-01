import { z } from "zod"
import type { AccountSave, ProviderAccount } from "@/features/settings/api/payments"
import { checkSecrets, nothingStored, typedSecrets } from "@/features/settings/payments"

/**
 * The N11 account form: the app key and app secret (n11 Satıcı Paneli >
 * Hesabım > API Hesapları), both written once. N11 has no seller number on
 * its calls and no test environment, so there is nothing else to fill.
 */

export type N11Account = ProviderAccount<Record<string, never>>

const SECRETS = ["app_key", "app_secret"] as const
const SECRET = /^[\x21-\x7E]{8,128}$/

export interface N11FormValues {
  app_key: string
  app_secret: string
}

export const n11FormValues = (): N11FormValues => ({ app_key: "", app_secret: "" })

/** Both secrets on the first save; afterwards an empty field keeps the stored one. */
export const n11SecretsRequired = (account: N11Account | undefined): boolean =>
  nothingStored(account)

export function n11FormSchema(account: N11Account | undefined) {
  return z.object({ app_key: z.string(), app_secret: z.string() }).superRefine((values, ctx) => {
    checkSecrets(values, SECRETS, n11SecretsRequired(account), ctx, SECRET)
  })
}

export const n11SaveBody = (values: N11FormValues): AccountSave => ({
  settings: {},
  ...typedSecrets({ ...values }, SECRETS),
})
