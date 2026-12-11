import { hashPii, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../env"

let key: Buffer | undefined
const hashKey = (): Buffer => (key ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY"))

/** An e-mail as everyone compares it: trimmed and lower-cased. */
export const normalisedEmail = (email: string): string => email.trim().toLowerCase()

/**
 * A staff e-mail as the directory and the entry gate key it (adr/0094 Ek
 * 2026-12-11 §5): its keyed hash (`CP_HASH_KEY`), 64 hex characters. The
 * address itself is never kept, logged or put in a workflow's input.
 */
export function directoryEmailHash(email: string): string {
  return hashPii(normalisedEmail(email), hashKey(), "cp-staff-directory.email")
}

/** A code's keyed hash, bound to its address's hash: the same code for another address differs. */
export function entryCodeHash(emailHash: string, code: string): string {
  return hashPii(`${emailHash}:${code}`, hashKey(), "app-entry.code")
}

/** A short, keyed name for an address in an audit row or a log line (never the address). */
export const auditKeyOf = (emailHash: string): string => emailHash.slice(0, 24)
