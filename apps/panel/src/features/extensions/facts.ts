import type { AutomationView } from "@/features/settings/api/automations"
import type {
  BirfaturaStatus,
  InvoicingSettings,
  ParasutStatus,
} from "@/features/settings/api/einvoice"
import type { FeatureState } from "@/features/settings/api/features"
import type { GoogleStatus } from "@/features/settings/api/google"
import type { IntegrationView } from "@/features/settings/api/integrations"
import type { FeedsStatus } from "@/features/settings/api/marketing-feeds"
import type { ProviderAccount } from "@/features/settings/api/payments"
import type { PttRanges } from "@/features/settings/api/ptt-barcodes"
import type { BankTransferSettings, PaymentSettings } from "@/features/settings/api/sections"
import type { InternationalSettings } from "@/features/settings/international"

/**
 * What the screens' own queries said, each absent until it answers (or
 * when the caller did not ask it: the menu's count asks only the core
 * four). A reader whose source is absent reads as "not known yet".
 */
export interface ExtensionFacts {
  features?: readonly FeatureState[]
  overview?: readonly IntegrationView[]
  accounts?: { accounts: readonly ProviderAccount[]; unavailable?: readonly string[] }
  ptt?: PttRanges
  payments?: PaymentSettings
  bank?: BankTransferSettings
  international?: InternationalSettings
  automations?: readonly AutomationView[]
  feeds?: FeedsStatus
  google?: GoogleStatus
  invoicing?: InvoicingSettings
  birfatura?: BirfaturaStatus
  parasut?: ParasutStatus
}

/** A line in words: an i18n key under `extensions.` and its values. */
export interface Line {
  key: string
  values?: Record<string, string | number>
}

export const line = (key: string, values?: Record<string, string | number>): Line =>
  values ? { key, values } : { key }

/** A fact of the detail: its label key under `extensions.facts.` and its value. */
export interface Fact {
  label: string
  value: Line | string
}

/**
 * One entry as its sources read now. `on`: null for a tool with no state
 * of its own (the accountant's package). `attention`: it runs, or is meant
 * to, but needs the shop (an account to connect, few barcodes left), with
 * the words of the action that fixes it.
 */
export interface Reading {
  on: boolean | null
  live?: Line
  attention?: { line: Line; action: string }
  /** A switch that cannot go on before its form is filled (the bank account). */
  incomplete?: boolean
  /** Locked by the platform's word, not a flag's (foreign sales before the legal steps). */
  platformLock?: boolean
  /**
   * Another entry this one needs on, while it is off (a warning, not a
   * block); `card`: any card provider.
   */
  requires?: string
  /** The detail's facts strip, at most three. */
  strip?: Fact[]
  /** The detail's other facts, as a definition list. */
  details?: Fact[]
}

/** `null`: a source has not answered; `hidden`: not offered here (the platform has no app for it). */
export type ReadResult = Reading | null | "hidden"
