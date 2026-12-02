import { z } from "zod"
import type { AccountSave, ProviderAccount } from "@/features/settings/api/payments"
import { checkSecrets, nothingStored, typedSecrets } from "@/features/settings/payments"

/**
 * The N11 account form: the app key and app secret (n11 Satıcı Paneli >
 * Hesabım > API Hesapları), both written once, and what every listing
 * takes: the shipment template's name (N11 takes the name) and the days to
 * hand a package over. N11 has no seller number on its calls and no test
 * environment.
 */

export type N11Account = ProviderAccount<{ shipment_template?: string; preparing_days?: number }>

const SECRETS = ["app_key", "app_secret"] as const
const SECRET = /^[\x21-\x7E]{8,128}$/
const A = "marketplaces.n11.account"
export const N11_DEFAULT_PREPARING_DAYS = 3

export interface N11FormValues {
  app_key: string
  app_secret: string
  shipment_template: string
  /** Text as typed; checked as a whole number 1–30. */
  preparing_days: string
}

export const n11FormValues = (account?: N11Account): N11FormValues => ({
  app_key: "",
  app_secret: "",
  shipment_template: account?.settings?.shipment_template ?? "",
  preparing_days: String(account?.settings?.preparing_days ?? N11_DEFAULT_PREPARING_DAYS),
})

/** Both secrets on the first save; afterwards an empty field keeps the stored one. */
export const n11SecretsRequired = (account: N11Account | undefined): boolean =>
  nothingStored(account)

export function n11FormSchema(account: N11Account | undefined) {
  return z
    .object({
      app_key: z.string(),
      app_secret: z.string(),
      shipment_template: z
        .string()
        .trim()
        .min(1, `${A}.templateInvalid`)
        .max(100, `${A}.templateInvalid`)
        .regex(/^[^\p{Cc}]+$/u, `${A}.templateInvalid`),
      preparing_days: z
        .string()
        .trim()
        .regex(/^\d{1,2}$/, `${A}.daysInvalid`)
        .refine((days) => Number(days) >= 1 && Number(days) <= 30, `${A}.daysInvalid`),
    })
    .superRefine((values, ctx) => {
      checkSecrets(values, SECRETS, n11SecretsRequired(account), ctx, SECRET)
    })
}

export const n11SaveBody = (values: N11FormValues): AccountSave => ({
  settings: {
    shipment_template: values.shipment_template.trim(),
    preparing_days: Number(values.preparing_days),
  },
  ...typedSecrets({ app_key: values.app_key, app_secret: values.app_secret }, SECRETS),
})
