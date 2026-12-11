import { keepPreviousData, queryOptions } from "@tanstack/react-query"
import type { LimitKey, TenantStatus, UsageSetup } from "@qticaret/types/control-plane"
import type { HealthState } from "@/features/monitoring/api"
import type { Plan } from "@/features/packages/api"
import type { RowVersion, ShopVersion } from "@/features/releases/api"
import { api } from "@/lib/api"

/**
 * The shops (adr/0061 §2, C7) as the control plane answers them. The list
 * holds no personal data; a shop's page does (its contacts), and reading it
 * is recorded.
 */

/**
 * Audit 3.2: a shop's latest backup as its runs recorded it ("Son yedek"):
 * when, how big, whether it went and why not; null when never backed up.
 */
export interface LastBackup {
  status: "succeeded" | "failed"
  at: string
  bytes: number | null
  files: boolean | null
  error_code: string | null
  run_id: string
}

export type CompanyKind = "company" | "sole_proprietor"
export type ContactRole = "owner" | "billing" | "technical"

export interface TenantRow {
  id: string
  slug: string
  /** Its Mağaza No (owner decision 2026-11-29): its support number, the staff's to search by. */
  shop_no: string
  name: string
  status: TenantStatus
  status_changed_at: string
  created_at: string
  primary_hostname: string | null
  package: { id: string; code: string; name: string } | null
  /** The subscription's next due date: billing (C16). */
  next_payment_on: string | null
  /** Ek C13: each probed target's latest standing; null when never probed. */
  health: { backend: HealthState | null; storefront: HealthState | null }
  /** Ek C18: what it reports running and whether that is its target. */
  version: RowVersion
  /** Ek C21: its setup checklist from its latest report; null when none came. */
  setup: UsageSetup | null
  /** Audit 3.2: its latest backup. */
  backup: LastBackup | null
  /** Its run under way and the step it is on; an older control plane sends none. */
  operation?: {
    run_id: string | null
    kind: string
    step: string | null
    started_at: string
  } | null
  /** A payment of it is past its day; an older control plane sends none. */
  overdue?: boolean
}

export interface TenantList {
  tenants: TenantRow[]
  count: number
  counts: Record<TenantStatus, number>
}

export interface Company {
  id: string
  kind: CompanyKind
  legal_name: string | null
  tax_office: string | null
  tax_number: string | null
  /** `*******1234`: the TCKN is never in an answer but the reveal's. */
  tckn_masked: string | null
  address_line: string | null
  district: string | null
  city: string | null
  postal_code: string | null
  country_code: string
}

export interface Contact {
  id: string
  name: string
  role: ContactRole
  email: string
  /** E.164. */
  phone: string | null
  is_primary_billing: boolean
  created_at: string
}

/** Why the last DNS check did not prove or route a domain (F16.7). */
export type DomainCheckError =
  | "txt_missing"
  | "txt_mismatch"
  | "dns_unavailable"
  | "expired"
  | "txt_lost"
  | "routing_missing"
  | "routing_mismatch"
  | "edge_pending"
  | "edge_failed"
  | "edge_unavailable"

/** The records the shop's owner publishes: the proof, and where to point (null before the server). */
export interface DomainDns {
  txt: { name: string; value: string }
  /** `apex`: a CNAME at a root domain (most DNS hosts refuse one; the panel says so). */
  routing: { type: "CNAME" | "A"; name: string; values: string[]; apex?: true } | null
}

/** The domain on Cloudflare for SaaS (adr/0061 Ek 2026-12-11); null when off or not made yet. */
export interface DomainEdge {
  status: string | null
  ssl_status: string | null
  state: "ready" | "pending" | "failed"
  /** TXT records Cloudflare asks the owner for while it is not ready. */
  records: { purpose: "certificate" | "ownership"; name: string; value: string }[]
}

export interface Domain {
  id: string
  hostname: string
  kind: "platform_subdomain" | "custom"
  verification: "pending" | "verified" | "active" | "failed"
  verification_error?: DomainCheckError | null
  verified_at?: string | null
  last_checked_at?: string | null
  is_primary: boolean
  /** A custom domain's records; null on the platform's subdomain. */
  dns?: DomainDns | null
  edge?: DomainEdge | null
  created_at: string
}

/** Whether the shop's hold on the domain is proven (it may be primary). */
export const isVerified = (domain: Pick<Domain, "verification">): boolean =>
  domain.verification === "verified" || domain.verification === "active"

export interface Note {
  id: string
  body: string
  pinned: boolean
  author_id: string | null
  author: string | null
  created_at: string
  updated_at: string
}

export interface Override {
  id: string
  key: LimitKey
  value: number | null
  reason: string
  expires_at: string | null
  created_by: string | null
  created_at: string
}

export interface EffectiveLimit {
  key: LimitKey
  /** Absent when the shop has no package. */
  package?: number | null
  /** Absent when no exception holds. */
  override?: number | null
  value: number | null
}

/** A platform flag as the shop's plan document carries it (adr/0061 Ek C9). */
export interface EffectiveFlag {
  key: string
  default: boolean
  /** Absent when the package sets none (or there is no package). */
  package?: boolean
  /** Absent when no exception holds. */
  override?: boolean
  value: boolean
}

export interface FeatureOverride {
  id: string
  key: string
  enabled: boolean
  reason: string
  expires_at: string | null
  created_by: string | null
  created_at: string
}

/** What the shop was last told and whether it took it; owner and operator only. */
export interface PlanDocumentState {
  issued: boolean
  serial?: number
  issued_at?: string
  push_status?: "pending" | "delivered" | "failed" | "superseded"
  push_error?: string | null
  push_attempts?: number
  pushed_at?: string | null
  pulled_at?: string | null
  push_target: string | null
}

export interface TenantDetail {
  tenant: {
    id: string
    slug: string
    shop_no: string
    /** `<code>.<platform>`, where its owner signs in (adr/0091 addendum); absent from an older control plane. */
    panel_hostname?: string
    name: string
    status: TenantStatus
    status_changed_at: string
    sector_pack: string | null
    /** C12: the pack's version the shop last applied, and when; null until it has. */
    sector_pack_version: number | null
    sector_pack_applied_at: string | null
    /** adr/0063 task 2.7: its ready-made look, and the version applied and when; null until it has. */
    preset: string | null
    preset_version: number | null
    preset_applied_at: string | null
    created_at: string
    created_by: string | null
    next_payment_on: string | null
  }
  company: Company | null
  contacts: Contact[]
  domains: Domain[]
  notes: Note[]
  package: Plan | null
  overrides: Override[]
  limits: EffectiveLimit[]
  platform_flags: { key: string; default: boolean }[]
  features: EffectiveFlag[]
  feature_overrides: FeatureOverride[]
  plan_document?: PlanDocumentState
  /** Ek C18: what it runs (its latest report), its target and whether they match. */
  version: ShopVersion
  /** Audit 3.2: its latest backup. */
  backup: LastBackup | null
  /** F16.11: its closing; "Kalıcı sil" opens at `retain_until`. */
  closure: Closure
}

export interface Closure {
  closed_at: string | null
  retain_until: string | null
  purged_at: string | null
  /** "Kurulumu kaldır" may be offered: being set up, never live, no order reported. */
  removable: boolean
}

export interface ActivityItem {
  id: string
  kind: "status" | "action"
  at: string
  actor: string | null
  action?: string
  changes?: Record<string, unknown> | null
  from_status?: TenantStatus | null
  to_status?: TenantStatus
  reason_code?: string
  /** A suspension's or its end's reason, in the staff member's words (Ek C15). */
  note?: string | null
}

/** The list's views over the live shops: each a reason to look (`SHOP_VIEWS` in the control plane). */
export const SHOP_VIEWS = [
  "unhealthy",
  "off_target",
  "setup_incomplete",
  "overdue",
  "operating",
] as const
export type ShopView = (typeof SHOP_VIEWS)[number]

/** The list's orders, as the control plane takes them. */
export const TENANT_SORTS = ["-created", "created", "name", "-name"] as const
export type TenantSort = (typeof TENANT_SORTS)[number]

export interface TenantFilters {
  status: TenantStatus | "all"
  q: string
  view?: ShopView | undefined
  sort?: TenantSort | undefined
  /** Zero-based. */
  page: number
}

export const TENANTS_PAGE_SIZE = 20
export const TENANTS_KEY = ["tenants"] as const

export const tenantsQuery = ({ status, q, view, sort, page }: TenantFilters) =>
  queryOptions({
    queryKey: [...TENANTS_KEY, "list", status, q, view ?? "", sort ?? "", page],
    queryFn: () =>
      api<TenantList>("/admin/cp/tenants", {
        query: {
          status: status === "all" ? undefined : status,
          q: q.trim() || undefined,
          view,
          sort: sort === "-created" ? undefined : sort,
          limit: TENANTS_PAGE_SIZE,
          offset: page * TENANTS_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  })

export const tenantPath = (id: string, rest = "") =>
  `/admin/cp/tenants/${encodeURIComponent(id)}${rest}`

export const tenantKey = (id: string) => [...TENANTS_KEY, "detail", id] as const

/** A shop in full (all staff); the read is recorded. */
export const tenantQuery = (id: string) =>
  queryOptions({
    queryKey: tenantKey(id),
    queryFn: () => api<TenantDetail>(tenantPath(id)),
  })

export const ACTIVITY_PAGE_SIZE = 30

/** A page of the shop's activity, newest first, before a moment (none: the newest). */
export const fetchActivity = (id: string, before: string | null) =>
  api<{ items: ActivityItem[]; next_before: string | null }>(tenantPath(id, "/activity"), {
    query: { limit: ACTIVITY_PAGE_SIZE, before: before ?? undefined },
  })
