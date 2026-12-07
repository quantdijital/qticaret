import { z } from "zod"
import type { MigrationSourceKind, StartMigration } from "@/features/settings/api/migration"
import { kindsOfBring } from "@/features/settings/api/migration-woocommerce"
import type { WooBring } from "@/features/settings/api/migration-woocommerce"
import { CATEGORY_BASE } from "@/features/settings/api/migration-wordpress"
import type { RunKindName } from "@/features/settings/api/migration-overview"
import { NO_PARCEL, readParcel } from "@/features/settings/components/migration/parcel"
import type { ParcelText } from "@/features/settings/components/migration/parcel"
import { fileProblem } from "@/features/settings/components/migration/wxr-file"

/** The new migration's five steps (adr/0042 Ek 2026-11-27). */
export const WIZARD_STEPS = ["source", "file", "kinds", "transfer", "result"] as const
export type WizardStepKey = (typeof WIZARD_STEPS)[number]

/** What the owner chose so far; the file stays in the page and is sent again to apply. */
export interface WizardDraft {
  source: MigrationSourceKind
  file: File | null
  url: string
  categoryBase: string
  parcel: ParcelText
  /** WooCommerce: the customers alone, or with their orders. */
  bring: WooBring
  /** WooCommerce: orders placed before this day are not read (YYYY-MM-DD); empty: every order. */
  since: string
}

export const emptyDraft = (source: MigrationSourceKind = "wordpress"): WizardDraft => ({
  source,
  file: null,
  url: "",
  categoryBase: "",
  parcel: NO_PARCEL,
  bring: "both",
  since: "",
})

/**
 * A source card's width so the last row has no hole: two a row on a
 * tablet (an odd last one takes the row), three a row from 1024 px (a
 * grid of six columns: a last row of two takes half each, one alone the row).
 */
export function sourceSpan(index: number, total: number): string {
  const tablet = index === total - 1 && total % 2 === 1 ? "sm:col-span-2" : ""
  const left = total % 3
  const inLastRow = left > 0 && index >= total - left
  const desktop = !inLastRow ? "lg:col-span-2" : left === 1 ? "lg:col-span-6" : "lg:col-span-3"
  return [tablet, desktop].filter(Boolean).join(" ")
}

const FILE_SOURCES = new Set<MigrationSourceKind>(["wordpress", "customers", "bundle"])
const url = z.url({ protocol: /^https?$/ })
const day = z.iso.date()

/** The start date's problem, as an i18n key: a real day, not after today; empty is none. */
export function sinceProblem(since: string, today: Date = new Date()): string | null {
  const value = since.trim()
  if (value === "") {
    return null
  }
  // The owner's own day (Swedish writes a date as YYYY-MM-DD)
  const own = today.toLocaleDateString("sv-SE")
  return day.safeParse(value).success && value <= own
    ? null
    : "settings.migration.woocommerce.errors.since"
}

/** What keeps the file step from going on, as an i18n key; null: ready. */
export function draftProblem(draft: WizardDraft): string | null {
  if (draft.source === "wordpress") {
    const problem = fileProblem(draft.file)
    if (problem) {
      return problem
    }
    const base = draft.categoryBase.trim()
    if (base.length > 64 || !CATEGORY_BASE.test(base)) {
      return "settings.migration.wordpress.errors.categoryBase"
    }
  } else if (FILE_SOURCES.has(draft.source) && !draft.file) {
    return "settings.migration.wizard.fileRequired"
  }
  if (draft.source === "woocommerce") {
    return draft.bring === "both" ? sinceProblem(draft.since) : null
  }
  if (draft.source === "feed" && !url.safeParse(draft.url.trim()).success) {
    return "settings.migration.wizard.urlRequired"
  }
  if (draft.source !== "customers" && readParcel(draft.parcel) === "invalid") {
    return "settings.migration.wordpress.errors.parcel"
  }
  return null
}

/** The request a preview (`check`) or the transfer (`apply`) sends. */
export function startOf(
  draft: WizardDraft,
  mode: "check" | "apply",
  kinds: readonly RunKindName[] = []
): StartMigration {
  if (draft.source === "woocommerce") {
    const since = draft.bring === "both" ? draft.since.trim() : ""
    return {
      kind: "woocommerce",
      mode,
      parcel: null,
      // The preview reads what the owner chose; the transfer, what they kept ticked
      kinds: mode === "check" || kinds.length === 0 ? kindsOfBring(draft.bring) : kinds,
      ...(since ? { since } : {}),
    }
  }
  const parcel = draft.source === "customers" ? null : readParcel(draft.parcel)
  return {
    kind: draft.source,
    mode,
    parcel: parcel === "invalid" ? null : parcel,
    file: draft.file,
    url: draft.url.trim(),
    categoryBase: draft.categoryBase.trim(),
    kinds,
  }
}
