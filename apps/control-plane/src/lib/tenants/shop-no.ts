import { randomInt } from "node:crypto"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * A new shop's Mağaza No (`SHOP_NO_PATTERN`, owner decision 2026-11-29):
 * drawn at random, six digits with no leading zero; once a few draws in a
 * row meet numbers already given, seven. Random, so a number tells nobody
 * how many shops there are or which came before; it is not a secret (the
 * shop's panel still asks for its e-mail and password).
 */

export const SHOP_NO_DIGITS = [6, 7] as const
/** Draws at one length before the next: past this, the six-digit space is running low. */
export const SHOP_NO_TRIES = 8

/** A random number of `digits` digits, the first never 0. */
export const randomShopNo = (digits: number): string =>
  String(randomInt(10 ** (digits - 1), 10 ** digits))

/**
 * The first drawn number `taken` does not know. `taken` sees every number
 * ever given, a deleted shop's too: a number is never handed to another shop.
 */
export async function issueShopNo(
  taken: (shopNo: string) => Promise<boolean>,
  draw: (digits: number) => string = randomShopNo
): Promise<string> {
  for (const digits of SHOP_NO_DIGITS) {
    for (let attempt = 0; attempt < SHOP_NO_TRIES; attempt++) {
      const candidate = draw(digits)
      if (!(await taken(candidate))) {
        return candidate
      }
    }
  }
  throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "cp.shop_no_exhausted")
}
