import { createHash } from "node:crypto"
import { docHrefs } from "../../../../lib/email-design/schema"
import { DEFAULT_MESSAGE_LOCALE, isMessageLocale } from "../../../../lib/messaging/locale"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import type MessagingModuleService from "../../../../modules/messaging/service"
import type { AuditedResource } from "../types"

/**
 * A customer message's words and switch (adr/0036 Ek 2026-11-10): each
 * field before and after, so the log says who reworded or turned off
 * which message. The texts are the shop's own, written for every customer.
 */
interface LoggedBlock {
  kind?: unknown
  part?: unknown
  href?: unknown
  src?: unknown
  doc?: unknown
}

/**
 * A saved layout as the log tells it (PR #583, D3): its blocks' kinds in
 * order (`system:order_summary`), every address it sends a customer to or
 * loads (buttons, pictures, the texts' links) and the whole body's sha256,
 * so a changed word shows as a changed digest. Null for the classic one.
 */
export function layoutRecordOf(
  body: Record<string, unknown> | null
): { layout: string[]; links: string[]; sha256: string } | null {
  const blocks = body?.["blocks"]
  if (!Array.isArray(blocks)) {
    return null
  }
  const list = blocks as LoggedBlock[]
  const links = list.flatMap((each) => [
    ...[each.href, each.src].filter((value): value is string => typeof value === "string"),
    ...docHrefs(each.doc),
  ])
  return {
    layout: list.map((each) =>
      each.kind === "system" ? `system:${String(each.part)}` : String(each.kind)
    ),
    links: [...new Set(links)],
    sha256: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
  }
}

export const MESSAGING_RESOURCES: readonly AuditedResource[] = [
  {
    method: "POST",
    route: "POST /admin/messaging/customer-messages/:name",
    pattern: /^\/admin\/messaging\/customer-messages\/(?<name>[a-z_.]+)$/i,
    resourceType: "message_template",
    resourceId: (params) => params["name"] ?? null,
    snapshot: async ({ scope, params }) => {
      const service = scope.resolve(MESSAGING_MODULE) as MessagingModuleService
      const row = await service.templateTextOf(params["name"] ?? "")
      return row
        ? {
            enabled: row.enabled,
            subject: row.subject,
            preheader: row.preheader,
            heading: row.heading,
            intro: row.intro,
            sms: row.sms,
          }
        : {}
    },
  },
  // docs/27 M3: its e-mail's layout, by language: block order, links, the body's digest
  {
    method: "POST",
    route: "POST /admin/messaging/customer-messages/:name/body",
    pattern: /^\/admin\/messaging\/customer-messages\/(?<name>[a-z_.]+)\/body$/i,
    resourceType: "message_template",
    resourceId: (params) => params["name"] ?? null,
    snapshot: async ({ scope, params, body }) => {
      const asked = (body as { locale?: unknown } | null)?.locale
      const locale = isMessageLocale(asked) ? asked : DEFAULT_MESSAGE_LOCALE
      const service = scope.resolve(MESSAGING_MODULE) as MessagingModuleService
      const row = await service.templateTextOf(params["name"] ?? "", locale)
      const record = layoutRecordOf(row?.body ?? null)
      return record ? { locale, ...record } : { locale, layout: null }
    },
  },
  // docs/24 E3: its words in another language, with their review state
  {
    method: "POST",
    route: "POST /admin/messaging/customer-messages/:name/translations/:locale",
    pattern:
      /^\/admin\/messaging\/customer-messages\/(?<name>[a-z_.]+)\/translations\/(?<locale>[a-z]{2})$/i,
    resourceType: "message_template",
    resourceId: (params) =>
      params["name"] && params["locale"] ? `${params["name"]}:${params["locale"]}` : null,
    snapshot: async ({ scope, params }) => {
      const locale = params["locale"] ?? ""
      if (!isMessageLocale(locale) || locale === DEFAULT_MESSAGE_LOCALE) {
        return {}
      }
      const service = scope.resolve(MESSAGING_MODULE) as MessagingModuleService
      const row = await service.templateTextOf(params["name"] ?? "", locale)
      return row
        ? {
            locale,
            translation_status: row.translation_status,
            subject: row.subject,
            preheader: row.preheader,
            heading: row.heading,
            intro: row.intro,
            sms: row.sms,
          }
        : {}
    },
  },
]
