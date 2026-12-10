/**
 * A shop's slug is its shop code (adr/0091, addendum 2026-12-02 §5; adr/0061
 * §2): its panel's and fallback storefront's host, its database's name,
 * fixed once made. The rules live in `@qticaret/types/control-plane`
 * (shop-code.ts), shared with the control plane's panel; this keeps the
 * names the control plane's code uses.
 */
import {
  RESERVED_SHOP_CODES,
  SHOP_CODE_PATTERN,
  shopCodeFromName,
  shopCodeProblem,
} from "@qticaret/types/control-plane"
import type { ShopCodeProblem } from "@qticaret/types/control-plane"

export const SLUG_PATTERN = SHOP_CODE_PATTERN

export const RESERVED_SLUGS = RESERVED_SHOP_CODES

export type SlugProblem = ShopCodeProblem

/** Why a slug cannot be used, or null when it can (taken or not is the database's to say). */
export const slugProblem = shopCodeProblem

/** A slug suggested from a shop's name (`Bıçak Atölyesi` → `bicak-atolyesi`); the panel does the same. */
export const slugFromName = shopCodeFromName
