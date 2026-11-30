import {
  hashPii,
  openEnvelopeText,
  parseEnvelope,
  parseKey,
  sealEnvelope,
  serializeEnvelope,
} from "@qticaret/server-kit"
import { parseEnv } from "../env"
import { masterKeyWrapper } from "../vault/keks"

/**
 * A forwarding target's address and code, keyed (docs/27 M6). The
 * address is personal data: sealed with the master key (envelope, bound
 * to the shop and the purpose) since a forward must reach it, found again
 * by its keyed hash (`CP_HASH_KEY`). The code is kept only as its keyed
 * hash, bound to its target. The rest of the code's rules: `codes.ts`.
 */

const context = (tenantId: string) => ({ purpose: "email-forward-target", tenant_id: tenantId })

export async function sealAddress(tenantId: string, address: string): Promise<string> {
  return serializeEnvelope(
    await sealEnvelope(address.trim().toLowerCase(), context(tenantId), masterKeyWrapper())
  )
}

export async function openAddress(tenantId: string, sealed: string): Promise<string> {
  return openEnvelopeText(parseEnvelope(sealed), context(tenantId), masterKeyWrapper())
}

let key: Buffer | undefined
const hashKey = (): Buffer => (key ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY"))

/** The address's keyed hash (lower-cased): one target per address and shop. */
export function addressHash(address: string): string {
  return hashPii(address.trim().toLowerCase(), hashKey(), "email-forward.address")
}

/** A code's keyed hash, bound to its target (the same code for another target differs). */
export function codeHash(targetId: string, code: string): string {
  return hashPii(`${targetId}:${code}`, hashKey(), "email-forward.code")
}
