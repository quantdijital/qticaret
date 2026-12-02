import { useMe } from "@/features/auth/api"
import { useShopRuns } from "@/features/provisioning/api"
import { canManageShops } from "@/features/tenants/permissions"
import { OperationStrip } from "./operation-strip"

/**
 * The shop page's "operation in progress" strip (stage one; stage two
 * moves it into the shop's header): shown only while the shop's latest
 * run goes, only to who reads runs. Read with the "Altyapı" tab's own
 * query, so it polls with it and stops when the run ends.
 */
export function ShopOperation({ tenantId }: { tenantId: string }) {
  const me = useMe()
  const allowed = canManageShops(me?.role)
  const runs = useShopRuns(tenantId, allowed)
  const run = runs.data?.latest
  if (!allowed || run?.status !== "running") {
    return null
  }
  const steps = run.steps ?? []
  const current = steps.find((step) => step.status === "running") ?? null
  return (
    <OperationStrip
      tenantId={tenantId}
      operation={{
        kind: run.kind,
        step: current?.name ?? null,
        started_at: run.started_at,
        steps: {
          done: steps.filter((step) => step.status === "succeeded" || step.status === "skipped")
            .length,
          total: steps.length,
        },
      }}
    />
  )
}
