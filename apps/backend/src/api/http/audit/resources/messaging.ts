import { DEFAULT_MESSAGE_LOCALE, isMessageLocale } from "../../../../lib/messaging/locale"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import type MessagingModuleService from "../../../../modules/messaging/service"
import type { AuditedResource } from "../types"

/**
 * A customer message's words and switch (adr/0036 Ek 2026-11-10): each
 * field before and after, so the log says who reworded or turned off
 * which message. The texts are the shop's own, written for every customer.
 */
/** A saved layout as the log tells it: its blocks' kinds in order (`system:order_summary`); null for the classic one. */
function layoutOf(body: Record<string, unknown> | null): string[] | null {
  const blocks = body?.["blocks"]
  if (!Array.isArray(blocks)) {
    return null
  }
  return blocks.map((each: { kind?: unknown; part?: unknown }) =>
    each.kind === "system" ? `system:${String(each.part)}` : String(each.kind)
  )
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
  // docs/27 M3: its e-mail's layout, by language; the blocks in order, not their words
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
      return { locale, layout: layoutOf(row?.body ?? null) }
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
