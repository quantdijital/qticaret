import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { PageTabs } from "@qticaret/admin-ui/patterns/page-tabs"
import type { PageTab } from "@qticaret/admin-ui/patterns/page-tabs"
import { canManageAiCredits } from "@/features/ai-credits/api/queries"
import { AiCreditsTab } from "@/features/ai-credits/components/ai-credits-tab"
import { useMe } from "@/features/auth/api"
import { SubscriptionTab } from "@/features/billing/components/subscription-tab"
import { UsageHealthTab } from "@/features/monitoring/components/usage-health-tab"
import { SetupTab } from "@/features/provisioning/components/setup-tab"
import { VersionTab } from "@/features/releases/components/version-tab"
import { SupportTab } from "@/features/support/components/support-tab"
import type { TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { shopSummaryQuery } from "@/features/tenants/summary"
import { ActivityCard } from "./activity-card"
import { CompanyCard } from "./company-card"
import { ContactsCard } from "./contacts-card"
import { DocumentCard } from "./document-card"
import { DomainsCard } from "./domains-card"
import { FlagsCard } from "./flags-card"
import { NotesCard } from "./notes-card"
import { PlanCard } from "./plan-card"

/**
 * The shop's six tabs (stage two, in order of use; eleven before):
 * Genel (setup checklist, usage, health) · Abonelik ve plan (charges,
 * plan and limits, flags, the company the invoice goes to, AI credit) ·
 * Altyapı (the runs, version, upgrade, backup) · Destek · Kişiler ve alan
 * adları · Notlar ve etkinlik. Who sees what is as before, part by part:
 * every role reads every tab; the runs and their actions are the owner's
 * and the operator's, the AI credit the owner's. Each old `?part=` is an
 * alias of the tab that holds its card now.
 */
export function ShopTabs({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const summary = useQuery(shopSummaryQuery(shop.tenant.id))
  const tabs: PageTab[] = [
    {
      key: "general",
      label: t("shopTabs.general"),
      aliases: ["usage"],
      content: <UsageHealthTab shop={shop} />,
    },
    {
      key: "plan",
      label: t("shopTabs.plan"),
      aliases: ["subscription", "ai-credits"],
      content: (
        <>
          <SubscriptionTab tenantId={shop.tenant.id} />
          <PlanCard shop={shop} />
          <FlagsCard shop={shop} />
          {shop.plan_document ? <DocumentCard state={shop.plan_document} /> : null}
          <CompanyCard shop={shop} />
          {/* adr/0085 §5: the owner's alone (route-table-ai.ts) */}
          {canManageAiCredits(me?.role) ? <AiCreditsTab shop={shop} /> : null}
        </>
      ),
    },
    {
      // `setup` kept: the wizard, the operations list and old links open it so
      key: "setup",
      label: t("shopTabs.setup"),
      aliases: ["version"],
      // Ek C10, C11: the runs and their actions are the owner's and the operator's; the
      // version and the latest backup (Ek C18, audit 3.2) every role's, as before
      content: canManageShops(me?.role) ? <SetupTab shop={shop} /> : <VersionTab shop={shop} />,
    },
    {
      key: "support",
      label: t("shopTabs.support"),
      count: summary.data?.support.open,
      content: <SupportTab tenantId={shop.tenant.id} />,
    },
    {
      key: "people",
      label: t("shopTabs.people"),
      aliases: ["contacts", "domains"],
      content: (
        <>
          <ContactsCard shop={shop} />
          <DomainsCard shop={shop} />
        </>
      ),
    },
    {
      key: "notes",
      label: t("shopTabs.notes"),
      aliases: ["activity"],
      count: shop.notes.length,
      content: (
        <>
          <NotesCard shop={shop} />
          <ActivityCard id={shop.tenant.id} />
        </>
      ),
    },
  ]
  return <PageTabs label={t("tenants.detail.tabs")} tabs={tabs} />
}
