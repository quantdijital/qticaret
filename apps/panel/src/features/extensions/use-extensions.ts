import { useQuery } from "@tanstack/react-query"
import { useCan, useCapabilities, useStaff } from "@/features/auth/api/staff"
import { automationsQuery } from "@/features/settings/api/automations"
import {
  birfaturaStatusQuery,
  parasutStatusQuery,
  type InvoicingSettings,
} from "@/features/settings/api/einvoice"
import { featuresQuery } from "@/features/settings/api/features"
import { googleQuery } from "@/features/settings/api/google"
import { integrationOverviewQuery } from "@/features/settings/api/integrations"
import { feedsQuery } from "@/features/settings/api/marketing-feeds"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { pttRangesQuery } from "@/features/settings/api/ptt-barcodes"
import { sectionQuery } from "@/features/settings/api/sections"
import type { BankTransferSettings, PaymentSettings } from "@/features/settings/api/sections"
import type { InternationalSettings } from "@/features/settings/international"
import type { ExtensionFacts } from "./facts"
import type { ExtensionView, Viewer } from "./state"
import { countsOf, viewsOf } from "./state"

/**
 * The four sources the menu's count reads (every signed-in page): the
 * flags, the integrations overview, the accounts and PTT's barcodes (only
 * while PTT is connected). The page reads the rest besides.
 */
function useCoreFacts(enabled: boolean): ExtensionFacts {
  const features = useQuery({ ...featuresQuery(), enabled })
  const overview = useQuery({ ...integrationOverviewQuery(), enabled })
  const accounts = useQuery({ ...providerAccountsQuery(), enabled })
  const pttOn = overview.data?.some((row) => row.id === "ptt" && row.state !== "not_set_up")
  const ptt = useQuery({ ...pttRangesQuery(), enabled: enabled && pttOn === true })
  return {
    ...(features.data ? { features: features.data } : {}),
    ...(overview.data ? { overview: overview.data } : {}),
    ...(accounts.data ? { accounts: accounts.data } : {}),
    ...(ptt.data ? { ptt: ptt.data } : {}),
  }
}

function useViewer(): Viewer {
  const staff = useStaff()
  const can = useCapabilities()
  return { isOwner: staff?.role === "owner", can }
}

/** Every source the page reads, from the screens' own queries (cached, shared with them). */
function usePageFacts(): ExtensionFacts {
  const core = useCoreFacts(true)
  const payments = useQuery(sectionQuery<PaymentSettings>("payments"))
  const bank = useQuery(sectionQuery<BankTransferSettings>("bank_transfer"))
  const international = useQuery(sectionQuery<InternationalSettings>("international"))
  const invoicing = useQuery(sectionQuery<InvoicingSettings>("invoicing"))
  const automations = useQuery(automationsQuery())
  const feeds = useQuery(feedsQuery())
  const google = useQuery(googleQuery())
  const birfatura = useQuery(birfaturaStatusQuery())
  const parasut = useQuery(parasutStatusQuery())
  return {
    ...core,
    ...(payments.data ? { payments: payments.data.values } : {}),
    ...(bank.data ? { bank: bank.data.values } : {}),
    ...(international.data ? { international: international.data.values } : {}),
    ...(invoicing.data ? { invoicing: invoicing.data.values } : {}),
    ...(automations.data ? { automations: automations.data } : {}),
    ...(feeds.data ? { feeds: feeds.data.feeds } : {}),
    ...(google.data ? { google: google.data.google } : {}),
    ...(birfatura.data ? { birfatura: birfatura.data } : {}),
    ...(parasut.data ? { parasut: parasut.data } : {}),
  }
}

export interface Extensions {
  views: ExtensionView[]
  facts: ExtensionFacts
  /** The flags, overview and accounts have answered: the page can draw its rows. */
  ready: boolean
}

/** The Eklentiler page's entries, each with its state, for the signed-in role. */
export function useExtensions(): Extensions {
  const facts = usePageFacts()
  const viewer = useViewer()
  return {
    views: viewsOf(facts, viewer),
    facts,
    ready: Boolean(facts.features && facts.overview && facts.accounts),
  }
}

/**
 * How many entries need the shop, for the menu's line: read from the core
 * sources only, for a role that may open the page (none asked otherwise).
 */
export function useExtensionAttention(): number {
  const allowed = useCan("settings")
  const facts = useCoreFacts(allowed)
  const viewer = useViewer()
  return allowed ? countsOf(viewsOf(facts, viewer)).attention : 0
}
