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

/** The shop number's unique indexes (live rows; every row, Migration20261130223000). */
export const SHOP_NO_INDEXES = ["IDX_tenant_shop_no_unique", "IDX_tenant_shop_no_ever"] as const

/** Times a new record is tried again after its number was taken meanwhile. */
export const SHOP_NO_CLASH_RETRIES = 3

/**
 * Whether `error` is one of the shop number's unique indexes
 * (`IDX_tenant_shop_no_unique`, `IDX_tenant_shop_no_ever`) refusing an insert:
 * two shops made at the same moment drew the same number (each checked it
 * free before either was written). Postgres's `23505`, or Medusa's
 * duplicate error, naming `shop_no`.
 */
export function isShopNoClash(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  const { code, type } = error as Error & { code?: unknown; type?: unknown }
  const duplicate =
    code === "23505" ||
    type === MedusaError.Types.DUPLICATE_ERROR ||
    /unique|duplicate|already exists/i.test(error.message)
  return (
    duplicate &&
    (error.message.includes("shop_no") ||
      SHOP_NO_INDEXES.some((index) => error.message.includes(index)))
  )
}

/**
 * A new record made again, with a fresh draw, when its number was taken
 * between the check and the insert (each try is its own transaction, so a
 * refused insert leaves nothing behind); any other error, or the last
 * clash, is thrown.
 */
export async function retryOnShopNoClash<T>(
  make: () => Promise<T>,
  retries: number = SHOP_NO_CLASH_RETRIES
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await make()
    } catch (error) {
      if (attempt >= retries || !isShopNoClash(error)) {
        throw error
      }
    }
  }
}
