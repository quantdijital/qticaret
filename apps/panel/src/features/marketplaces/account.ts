import { z } from "zod"
import type { AccountSave, ProviderAccount } from "@/features/settings/api/payments"
import { checkSecrets, nothingStored, typedSecrets } from "@/features/settings/payments"

/**
 * The Trendyol account form (adr/0092 §6): the seller number in the clear,
 * the API key and secret written once, test mode (Trendyol's stage
 * environment, its own keys). Another seller number or mode is another
 * account: both secrets again, as the server asks.
 */

export type TrendyolAccount = ProviderAccount<{ seller_id: string; test_mode: boolean }>

const SECRETS = ["api_key", "api_secret"] as const
const SECRET = /^[\x21-\x7E]{8,128}$/
export const SELLER_ID = /^\d{1,15}$/

export interface TrendyolFormValues {
  seller_id: string
  api_key: string
  api_secret: string
  test_mode: boolean
}

export const trendyolFormValues = (account: TrendyolAccount | undefined): TrendyolFormValues => ({
  seller_id: account?.settings?.seller_id ?? "",
  api_key: "",
  api_secret: "",
  test_mode: account?.settings?.test_mode ?? false,
})

export function trendyolSecretsRequired(
  account: TrendyolAccount | undefined,
  values: Pick<TrendyolFormValues, "seller_id" | "test_mode">
): boolean {
  const stored = account?.settings
  return (
    nothingStored(account) ||
    (stored?.seller_id ?? "") !== values.seller_id.trim() ||
    stored?.test_mode !== values.test_mode
  )
}

export function trendyolFormSchema(account: TrendyolAccount | undefined) {
  return z
    .object({
      seller_id: z
        .string()
        .trim()
        .regex(SELLER_ID, "marketplaces.trendyol.account.sellerIdInvalid"),
      api_key: z.string(),
      api_secret: z.string(),
      test_mode: z.boolean(),
    })
    .superRefine((values, ctx) => {
      checkSecrets(values, SECRETS, trendyolSecretsRequired(account, values), ctx, SECRET)
      // The key is Basic auth's user half: a colon in it would move the split
      if (values.api_key.includes(":")) {
        ctx.addIssue({
          code: "custom",
          path: ["api_key"],
          message: "settings.payments.account.secretFormat",
        })
      }
    })
}

export const trendyolSaveBody = (values: TrendyolFormValues): AccountSave => ({
  settings: { seller_id: values.seller_id.trim(), test_mode: values.test_mode },
  ...typedSecrets({ ...values }, SECRETS),
})
