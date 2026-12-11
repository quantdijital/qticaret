import { z } from "@medusajs/framework/zod"

/**
 * The shared Resend account's webhook (adr/0036 Ek 2026-12-11), part of
 * the control plane's env schema. Every shop sends through one Resend
 * account; its one webhook points here (`POST /hooks/resend`) and this is
 * that webhook's signing secret (Resend's `whsec_…`). Unset: the hook
 * answers 404 and no report reaches a shop. Never logged.
 */
export const RESEND_REPORTS_ENV = {
  RESEND_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_[A-Za-z0-9+/=]{16,200}$/, "must be a Resend signing secret (whsec_…)")
    .optional(),
}
