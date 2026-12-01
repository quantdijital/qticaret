import { z } from "@medusajs/framework/zod"
import { MARKETPLACES_TRENDYOL } from "../platform-settings/features"

/**
 * The marketplaces a shop connects with its own account (adr/0092 §6),
 * spread into `CREDENTIAL_PROVIDERS` (providers.ts). Each is connected and
 * checked only while its package flag is on (`marketplaceFlagOf`).
 */

export const MARKETPLACE_CREDENTIAL_PROVIDERS = {
  // Trendyol Satıcı Paneli > Hesap Bilgilerim > Entegrasyon Bilgileri: the seller number
  // (shown), the API key and secret. The stage environment has its own keys: switching
  // asks for both again, as does another seller number
  trendyol: {
    settings: z
      .object({
        seller_id: z
          .string()
          .trim()
          .regex(/^\d{1,15}$/, "trendyol.seller_id_invalid"),
        test_mode: z.boolean(),
      })
      .strict(),
    secrets: ["api_key", "api_secret"],
    secret: z
      .string()
      .trim()
      .regex(/^[\x21-\x7E]{8,128}$/, "integration_credentials.secret_invalid"),
    // The key is the user half of Basic auth's `key:secret` pair: a colon in it would move
    // the split (security review D3)
    secretFields: {
      api_key: z
        .string()
        .trim()
        .regex(/^[\x21-\x39\x3B-\x7E]{8,128}$/, "integration_credentials.secret_invalid"),
    },
    identity: ["seller_id", "test_mode"],
    optional: [],
  },
} as const

const FLAGS: Readonly<Record<string, string>> = { trendyol: MARKETPLACES_TRENDYOL }

/** The package flag a marketplace provider needs; undefined for any other provider. */
export const marketplaceFlagOf = (provider: string): string | undefined =>
  Object.hasOwn(FLAGS, provider) ? FLAGS[provider] : undefined
