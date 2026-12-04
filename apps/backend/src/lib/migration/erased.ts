import { hashPii, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../env"

/**
 * A moved customer erased here (KVKK, F13.5): their migration record keeps
 * no key that names them, only this keyed digest of it, so a migration run
 * again knows them and does not bring them back (F14 closing review).
 */
export const erasedKeyOf = (sourceKey: string): string =>
  `erased:${hashPii(sourceKey, parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY"), "migration.erased")}`

/**
 * An e-mail address of a person erased here, as the same keyed digest:
 * kept so a later run writes an old order sent from it in erased form
 * (an order key never seen before, a guest's too), never with their data.
 */
export const erasedEmailKeyOf = (email: string): string =>
  erasedKeyOf(`email:${email.trim().toLowerCase()}`)
