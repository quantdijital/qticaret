import { z } from "@medusajs/framework/zod"
import {
  GRANT_LIMIT_MAX,
  LIMIT_KEYS,
  TENANT_STATUSES,
  isGrantLimit,
  isPlatformFlag,
} from "@qticaret/types/control-plane"
import { isValidTckn, isValidVkn } from "@qticaret/server-kit"
import { COMPANY_KINDS, CONTACT_ROLES, NOTE_MAX } from "../../../../lib/tenants/kinds"
import { normalizePhone } from "../../../../lib/tenants/phone"
import {
  DEFAULT_SECTOR_PACK,
  isKnownSectorPack,
  isPresetOf,
  sampleProductsOf,
} from "../../../../lib/tenants/sector-packs"
import { slugProblem } from "../../../../lib/tenants/slug"
import { SHOP_VIEWS } from "../../../../lib/fleet/shop-views"

/** The shops list's orders: newest or oldest first, by name either way. */
export const TENANT_SORTS = ["-created", "created", "name", "-name"] as const

// Control and invisible format characters never make a name or an address
const CLEAN = /^[^\p{Cc}\p{Cf}\u2028\u2029]*$/u
// A note keeps its line breaks
const CLEAN_TEXT = /^(?:[^\p{Cc}\p{Cf}]|[\n\r\t])*$/u

const name = z.string().trim().min(1, "cp.name_required").max(100).regex(CLEAN, "cp.name_invalid")
const id = z.string().min(1).max(64)

/** An optional text field: blank means "not known" (null), absent means "unchanged". */
const blankable = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(CLEAN, "cp.text_invalid")
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

const digits = (check: (value: string) => boolean, message: string) =>
  z
    .string()
    .trim()
    .transform((value) => value.replace(/\s/g, ""))
    .refine((value) => value === "" || check(value), message)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

export const GetTenants = z
  .object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(TENANT_STATUSES).optional(),
    package_id: id.optional(),
    // Stage one of the redesign: a reason to look (lib/fleet/fleet-facts.ts), and the order
    view: z.enum(SHOP_VIEWS).optional(),
    sort: z.enum(TENANT_SORTS).default("-created"),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type GetTenantsType = z.infer<typeof GetTenants>

/** A new shop record: its name and slug (fixed), optionally its package and sector pack (C11). */
export const PostTenant = z
  .object({
    name,
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .superRefine((value, ctx) => {
        const problem = slugProblem(value)
        if (problem) {
          ctx.addIssue({ code: "custom", message: problem })
        }
      }),
    package_id: id.nullable().optional(),
    // C12: any pack this control plane has (packages/sector-packs)
    sector_pack: z
      .string()
      .max(40)
      .refine(isKnownSectorPack, "cp.sector_pack_unknown")
      .nullable()
      .optional(),
    // adr/0063 task 2.7: one of the chosen pack's looks (none: no look applied)
    preset: z.string().min(1).max(40).nullable().optional(),
    // Review L2: the owner's e-mail and phone as the storefront contact (default: yes)
    storefront_contact: z.boolean().optional(),
    // The pack's sample catalogue at setup (default: no); only a pack with samples
    sample_catalog: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.preset && !isPresetOf(value.sector_pack ?? DEFAULT_SECTOR_PACK, value.preset)) {
      ctx.addIssue({ code: "custom", path: ["preset"], message: "cp.preset_unknown" })
    }
    if (value.sample_catalog && sampleProductsOf(value.sector_pack ?? DEFAULT_SECTOR_PACK) === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["sample_catalog"],
        message: "cp.sample_catalog_unavailable",
      })
    }
  })
export type PostTenantType = z.infer<typeof PostTenant>

/**
 * A new shop's address asked while typed (C11): either or both, each
 * bounded so a query cannot carry a long text to the database.
 */
export const GetTenantAvailability = z
  .object({
    slug: z.string().max(64).optional(),
    hostname: z.string().trim().min(1).max(253).optional(),
  })
  .strict()
export type GetTenantAvailabilityType = z.infer<typeof GetTenantAvailability>

export const PostTenantUpdate = z.object({ name }).strict()
export type PostTenantUpdateType = z.infer<typeof PostTenantUpdate>

/** The company, field by field: absent unchanged, blank cleared. */
export const PostCompany = z
  .object({
    kind: z.enum(COMPANY_KINDS).optional(),
    legal_name: blankable(200),
    tax_office: blankable(100),
    tax_number: digits(isValidVkn, "cp.vkn_invalid"),
    tckn: digits(isValidTckn, "cp.tckn_invalid"),
    address_line: blankable(300),
    district: blankable(100),
    city: blankable(100),
    postal_code: digits((value) => /^\d{5}$/.test(value), "cp.postal_code_invalid"),
  })
  .strict()
export type PostCompanyType = z.infer<typeof PostCompany>

export const PostContact = z
  .object({
    name,
    role: z.enum(CONTACT_ROLES),
    email: z
      .email({ error: "cp.email_invalid" })
      .max(254)
      .transform((value) => value.trim().toLowerCase()),
    phone: z
      .string()
      .max(40)
      .transform((value, ctx) => {
        if (value.trim() === "") {
          return null
        }
        const phone = normalizePhone(value)
        if (!phone) {
          ctx.addIssue({ code: "custom", message: "cp.phone_invalid" })
          return z.NEVER
        }
        return phone
      })
      .nullable()
      .optional(),
    is_primary_billing: z.boolean().optional(),
  })
  .strict()
export type PostContactType = z.infer<typeof PostContact>

export const PostDomain = z.object({ hostname: z.string().trim().min(1).max(253) }).strict()
export type PostDomainType = z.infer<typeof PostDomain>

// docs/27 M1: the shop's sending domain at SES (checked again by `sendingDomainOf`)
export const PostEmailSender = z.object({ domain: z.string().trim().min(4).max(253) }).strict()
export type PostEmailSenderType = z.infer<typeof PostEmailSender>

// docs/27 M1: the staff's own marketing day limit for a warming shop (null: the ramp's);
// 0 is allowed on purpose: it stops the shop's marketing (`marketing_paused`), transactional still goes
export const PostEmailWarmup = z
  .object({ limit: z.number().int().min(0).max(1_000_000).nullable() })
  .strict()
export type PostEmailWarmupType = z.infer<typeof PostEmailWarmup>

const noteBody = z
  .string()
  .trim()
  .min(1, "cp.note_required")
  .max(NOTE_MAX, "cp.note_too_long")
  .regex(CLEAN_TEXT, "cp.text_invalid")

export const PostNote = z.object({ body: noteBody, pinned: z.boolean().optional() }).strict()
export type PostNoteType = z.infer<typeof PostNote>

export const PostNoteUpdate = z
  .object({ body: noteBody.optional(), pinned: z.boolean().optional() })
  .strict()
  .refine((value) => value.body !== undefined || value.pinned !== undefined, "cp.nothing_to_save")
export type PostNoteUpdateType = z.infer<typeof PostNoteUpdate>

/** The package a shop is on; null takes it off its package. */
export const PostTenantPlan = z.object({ package_id: id.nullable() }).strict()
export type PostTenantPlanType = z.infer<typeof PostTenantPlan>

/** A limit value: a whole count or megabytes, null for no limit. */
export const limitValue = z.number().int().min(0).max(1_000_000_000).nullable()

/** An exception's reason: required, so the activity says why a shop differs from its package. */
const reason = z
  .string()
  .trim()
  .min(3, "cp.reason_required")
  .max(500)
  .regex(CLEAN_TEXT, "cp.text_invalid")

/** A suspension or its end (Ek C15): why, required, kept on the status row. */
export const PostStatusMove = z.object({ reason }).strict()
export type PostStatusMoveType = z.infer<typeof PostStatusMove>

/** F16.11: the shop's slug typed again (checked against it by the route). */
const confirm = z.string().trim().min(1, "cp.confirm_mismatch").max(64)

/** "Mağazayı kapat": the slug typed and why (kept on the status row). */
export const PostCloseTenant = z.object({ confirm, reason }).strict()
export type PostCloseTenantType = z.infer<typeof PostCloseTenant>

/** "Kurulumu kaldır" and "Kalıcı sil": the slug typed. */
export const PostConfirmSlug = z.object({ confirm }).strict()
export type PostConfirmSlugType = z.infer<typeof PostConfirmSlug>

/** An exception's optional end; never already past. */
const expiresAt = z.iso
  .datetime({ offset: true })
  .refine((value) => new Date(value).getTime() > Date.now(), "cp.override_expired")
  .nullable()
  .optional()

export const PostOverride = z
  .object({ key: z.enum(LIMIT_KEYS), value: limitValue, reason, expires_at: expiresAt })
  .strict()
  // A grant (adr/0085 K5) is a whole number up to its most: free credits are never unlimited
  .refine(
    (value) => !isGrantLimit(value.key) || (value.value !== null && value.value <= GRANT_LIMIT_MAX),
    {
      path: ["value"],
      message: "cp.limit_grant_unlimited",
    }
  )
export type PostOverrideType = z.infer<typeof PostOverride>

/** A key of the shared platform flag list (Ek C9); any other is refused. */
export const platformFlagKey = z
  .string()
  .max(100)
  .refine((key) => isPlatformFlag(key, process.env["NODE_ENV"]), "cp.flag_unknown")

/** A shop's exception for one platform flag (Ek C9), beside the limits'. */
export const PostFeatureOverride = z
  .object({ key: platformFlagKey, enabled: z.boolean(), reason, expires_at: expiresAt })
  .strict()
export type PostFeatureOverrideType = z.infer<typeof PostFeatureOverride>

export const GetActivity = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    before: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
export type GetActivityType = z.infer<typeof GetActivity>
