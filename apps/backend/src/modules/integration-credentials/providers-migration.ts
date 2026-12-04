import { z } from "@medusajs/framework/zod"
import {
  CONSUMER_KEY,
  CONSUMER_SECRET,
  wooCommerceSiteUrl,
} from "../../lib/migration/woocommerce/credentials"

/**
 * The old shops a shop moves from with a read-only key (adr/0042), spread
 * into `CREDENTIAL_PROVIDERS` (providers.ts). Shopify stays there.
 */

export const MIGRATION_CREDENTIAL_PROVIDERS = {
  // WooCommerce > Settings > Advanced > REST API: a key with read permission. The address is
  // the site's own (https, stored as its origin and sub-path); another address is another
  // account and asks for the key and secret again: they never go to a site they were not
  // written for
  woocommerce: {
    settings: z
      .object({
        site_url: z
          .string()
          .max(2048)
          .transform((value, ctx) => {
            const url = wooCommerceSiteUrl(value)
            if (url === null) {
              ctx.addIssue({ code: "custom", message: "woocommerce.site_url_invalid" })
              return z.NEVER
            }
            return url
          }),
      })
      .strict(),
    secrets: ["consumer_key", "consumer_secret"],
    secret: z
      .string()
      .trim()
      .regex(/^[\x21-\x7E]{8,128}$/, "integration_credentials.secret_invalid"),
    // The key is the user half of Basic auth's `key:secret`: no colon, WooCommerce's own form
    secretFields: {
      consumer_key: z.string().trim().regex(CONSUMER_KEY, "woocommerce.consumer_key_invalid"),
      consumer_secret: z
        .string()
        .trim()
        .regex(CONSUMER_SECRET, "woocommerce.consumer_secret_invalid"),
    },
    identity: ["site_url"],
    optional: [],
  },
} as const
