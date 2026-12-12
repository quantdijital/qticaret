import type { MedusaContainer } from "@medusajs/framework/types"
import { RESEND_TAGS, resendTagOf } from "@qticaret/server-kit"
import type { ResendEvent } from "@qticaret/server-kit"
import { SHOP_CODE_PATTERN, tenantIdSchema } from "@qticaret/types/control-plane"
import { tenantsIn } from "../../workflows/modules"

type Container = Pick<MedusaContainer, "resolve">

/** Why a report reaches no shop, as a code (logged; never an address). */
export type UnroutedReason =
  "no_tag" | "tag_invalid" | "tenant_unknown" | "tenant_closed" | "no_target"

export type ReportTenant =
  { ok: true; tenantId: string; apiBaseUrl: string } | { ok: false; reason: UnroutedReason }

/** A host as the shop's legacy tag writes it (apps/backend `tenantTag`): `_` for anything else. */
export const hostTag = (host: string): string => host.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 200)

/**
 * The shop code a legacy `tenant` tag names: a Docker shop's tag is its
 * panel's host (`<code>.<PLATFORM_DOMAIN>`, adr/0091 addendum §1) written
 * as a tag, so `<code>_<platform tag>`. Null for anything else.
 */
export function shopCodeOfHostTag(tag: string, platformDomain: string): string | null {
  const suffix = `_${hostTag(platformDomain)}`
  if (!tag.endsWith(suffix)) {
    return null
  }
  const code = tag.slice(0, -suffix.length)
  return SHOP_CODE_PATTERN.test(code) ? code : null
}

/**
 * The shop a Resend report is about (adr/0036 Ek 2026-12-11): the send's
 * `tenant_id` tag (every managed shop's send carries its id), else, for a
 * send made before the shops carried it, the legacy `tenant` tag read as
 * its panel's host. A closed shop's reports go nowhere (its data is
 * leaving), nor do those of a shop with no internal address.
 */
export async function reportTenant(
  container: Container,
  event: ResendEvent,
  platformDomain: string
): Promise<ReportTenant> {
  const id = resendTagOf(event, RESEND_TAGS.tenantId)
  const legacy = resendTagOf(event, RESEND_TAGS.tenant)
  let filter: { id: string } | { slug: string }
  if (id !== undefined) {
    if (!tenantIdSchema.safeParse(id).success) {
      return { ok: false, reason: "tag_invalid" }
    }
    filter = { id }
  } else if (legacy !== undefined) {
    const slug = shopCodeOfHostTag(legacy, platformDomain)
    if (slug === null) {
      return { ok: false, reason: "tag_invalid" }
    }
    filter = { slug }
  } else {
    return { ok: false, reason: "no_tag" }
  }
  const [tenant] = await tenantsIn(container).listTenants(filter, { take: 1 })
  if (!tenant) {
    return { ok: false, reason: "tenant_unknown" }
  }
  if (tenant.status === "closed" || tenant.purged_at !== null) {
    return { ok: false, reason: "tenant_closed" }
  }
  if (!tenant.api_base_url) {
    return { ok: false, reason: "no_target" }
  }
  return { ok: true, tenantId: tenant.id, apiBaseUrl: tenant.api_base_url }
}
