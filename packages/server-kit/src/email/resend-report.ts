import { z } from "zod"

/**
 * Resend's delivery reports (adr/0036), as far as a suppression goes: the
 * event's type, its recipients, a bounce's kind and the send's tags. Read
 * by the shop (its legacy `/hooks/resend`) and by the control plane, which
 * receives the account's one webhook and hands each report to the shop
 * that sent the mail (adr/0036 Ek 2026-12-11). Pure; never throws on input.
 */

/** The tags a shop's Resend send carries (apps/backend transports.ts). */
export const RESEND_TAGS = {
  /** The shop backend's host, `_` for anything else (the legacy tag). */
  tenant: "tenant",
  /** The shop's control plane id (`ten_…`), when it has one. */
  tenantId: "tenant_id",
} as const

const address = z.string().max(320)

/** What a report says, as far as a suppression goes. */
export const resendEvent = z
  .object({
    type: z.string().max(64),
    data: z
      .object({
        to: z.union([address, z.array(address).max(50)]).optional(),
        bounce: z
          .object({ type: z.string().max(40).optional(), subType: z.string().max(40).optional() })
          .loose()
          .optional(),
        // The send's tags, as a map (Resend's report format)
        tags: z.record(z.string().max(256), z.string().max(256)).optional(),
      })
      .loose(),
  })
  .loose()

export type ResendEvent = z.infer<typeof resendEvent>

/** The signed body as a report; null when it is not JSON or not one. */
export function parseResendEvent(body: string): ResendEvent | null {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return null
  }
  const parsed = resendEvent.safeParse(json)
  return parsed.success ? parsed.data : null
}

export interface ResendSuppression {
  reason: "bounce" | "complaint"
  detail: string | null
}

/** Whether the report puts its addresses on the list, and why: a hard bounce or a complaint. */
export function suppressionOf(event: ResendEvent): ResendSuppression | null {
  if (event.type === "email.complained") {
    return { reason: "complaint", detail: null }
  }
  // A transient bounce (a full mailbox) may pass next time; only a permanent one is final
  if (event.type === "email.bounced" && event.data.bounce?.type === "Permanent") {
    return { reason: "bounce", detail: event.data.bounce.subType ?? event.data.bounce.type }
  }
  return null
}

export const recipientsOf = (event: ResendEvent): string[] => {
  const to = event.data.to
  return to === undefined ? [] : Array.isArray(to) ? to : [to]
}

/** A tag's value on the report's send, if it has it. */
export const resendTagOf = (event: ResendEvent, name: string): string | undefined =>
  event.data.tags?.[name]
