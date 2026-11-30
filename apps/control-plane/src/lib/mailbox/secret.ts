import {
  openEnvelopeText,
  parseEnvelope,
  sealEnvelope,
  serializeEnvelope,
} from "@qticaret/server-kit"
import { masterKeyWrapper } from "../vault/keks"

/**
 * A mailbox password on its way to the provider (docs/27 M7). No secret
 * travels through a workflow in the clear (adr/0061 §4.3): the route
 * seals it with the master key (envelope, bound to the shop and the
 * mailbox: its local part when made, its id when its password changes), the provider's step opens it and hands it on. It is
 * never written anywhere; the sealed form lives as long as the request.
 */

const context = (tenantId: string, ref: string) => ({
  purpose: "mailbox-password",
  tenant_id: tenantId,
  ref,
})

export async function sealPassword(
  tenantId: string,
  ref: string,
  password: string
): Promise<string> {
  return serializeEnvelope(await sealEnvelope(password, context(tenantId, ref), masterKeyWrapper()))
}

export async function openPassword(tenantId: string, ref: string, sealed: string): Promise<string> {
  return openEnvelopeText(parseEnvelope(sealed), context(tenantId, ref), masterKeyWrapper())
}
