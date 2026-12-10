import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { provisioningQuery } from "@/features/provisioning/api"
import type { ProvisioningState } from "@/features/provisioning/api"
import { VersionCard } from "@/features/releases/components/version-card"
import { tenantKey } from "@/features/tenants/api"
import type { TenantDetail } from "@/features/tenants/api"
import { errorText } from "@/lib/errors"
import { ActionsCard } from "./actions-card"
import { BackupCard } from "./backup-card"
import { HistoryCard } from "./history-card"
import { LocalPanelCard } from "./local-panel-card"
import { PackCard } from "./pack-card"
import { LatestRunCard } from "./run-card"
import { UpgradeCard } from "./upgrade-card"

/** The port the shop's backend was given (a setup run keeps it; later runs reuse it). */
const portOf = (state: ProvisioningState): number | null =>
  state.latest?.port ?? state.runs.find((run) => run.port !== null)?.port ?? null

/**
 * The shop's "Altyapı" tab as the owner and the operator see it (Ek C10,
 * C11, C18, audit 3.1/3.2; "Kurulum" until stage one, `?part=setup` kept;
 * stage two took in "Sürüm ve yedek"; other roles see `VersionTab`): the latest run as a run
 * view (its kind, who started it, its timeline), live while it goes (every two seconds; not while the
 * browser tab is hidden), the actions and the sector pack (C12) beside
 * it, and every run below. The closing's actions are in the page's
 * "Tehlikeli işlemler" menu (stage two). When a run ends the shop's page
 * is read again: a setup makes it `active`.
 */
export function SetupTab({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const id = shop.tenant.id
  const query = useQuery(provisioningQuery(id))
  const state = query.data
  const status = state?.latest?.status
  const seen = useRef(status)
  useEffect(() => {
    if (seen.current === "running" && status !== undefined && status !== "running") {
      void client.invalidateQueries({ queryKey: tenantKey(id) })
    }
    seen.current = status
  }, [client, id, status])

  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  if (!state) {
    return <Skeleton className="h-64 rounded-lg" />
  }
  const port = state.provisioner === "local" ? portOf(state) : null
  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
      {/* What starts a run beside where it is followed (stage two): the upgrade and the
          backup next to the latest run's timeline */}
      <PageGrid from="lg">
        <PageColumn span={7}>
          <LatestRunCard run={state.latest} />
        </PageColumn>
        <PageColumn span={5}>
          <UpgradeCard shop={shop} />
          <BackupCard shop={shop} />
        </PageColumn>
      </PageGrid>
      {/* Three short cards of one height side by side from 1280 px; stacked below, each full width */}
      <div className="grid grid-cols-1 items-stretch gap-[var(--grid-gap)] xl:grid-cols-3 [&>section]:h-full">
        <VersionCard shop={shop} />
        <ActionsCard tenantId={id} status={shop.tenant.status} state={state} />
        <PackCard tenantId={id} status={shop.tenant.status} state={state} shop={shop.tenant} />
        {port !== null ? <LocalPanelCard port={port} /> : null}
      </div>
      {state.runs.length > 0 ? <HistoryCard tenantId={id} runs={state.runs} /> : null}
    </div>
  )
}
