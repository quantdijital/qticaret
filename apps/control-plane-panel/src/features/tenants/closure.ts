import type { ClosureAction, ProvisioningState } from "@/features/provisioning/api"
import type { TenantDetail } from "@/features/tenants/api"

/**
 * What the "Kapatma" card offers (F16.11), by the control plane's own
 * rules (`lib/tenants/closure.ts`), so a button is not offered where it
 * would refuse; the control plane decides again. Every action needs a
 * provisioner here and no run under way.
 */

export interface ClosureView {
  /** A text key for the card's description, with its values. */
  description: string
  values: Record<string, string>
  actions: { action: ClosureAction; enabled: boolean }[]
  /** Text keys, each with the date it names (formatted by the card). */
  notes: { key: string; date?: string }[]
  /** The restore runbook's link is shown (the data is gone, or reopening needs it). */
  runbook: boolean
}

const RUNS: readonly string[] = ["active", "restricted", "suspended"]

export function closureView(
  shop: TenantDetail,
  state: ProvisioningState | undefined,
  now: Date
): ClosureView {
  const { status } = shop.tenant
  const { closure } = shop
  const notes: ClosureView["notes"] = []
  const ready = !!state && state.provisioner !== null && state.latest?.status !== "running"
  if (state?.provisioner === null) {
    notes.push({ key: "closure.notes.noProvisioner" })
  } else if (state?.latest?.status === "running") {
    notes.push({ key: "closure.notes.busy" })
  }
  const view = (
    description: string,
    actions: ClosureView["actions"],
    extra: Partial<ClosureView> = {}
  ): ClosureView => ({ description, values: {}, actions, notes, runbook: false, ...extra })

  if (RUNS.includes(status)) {
    return view("closure.describe.open", [{ action: "close", enabled: ready }])
  }
  if (status === "closing") {
    return view("closure.describe.closing", [{ action: "close", enabled: ready }])
  }
  if (status === "provisioning") {
    if (!closure.removable) {
      notes.push({ key: "closure.notes.wentLive" })
    }
    return view("closure.describe.provisioning", [
      { action: "remove-setup", enabled: ready && closure.removable },
    ])
  }
  // Closed
  if (closure.purged_at) {
    // A deletion that stopped half way is run again (the control plane allows it)
    const failed = state?.latest?.kind === "purge" && state.latest.status === "failed"
    if (failed) {
      notes.push({ key: "closure.notes.purgeFailed" })
      return view("closure.describe.purged", [{ action: "purge", enabled: ready }], {
        runbook: true,
      })
    }
    notes.push({ key: "closure.notes.purged", date: closure.purged_at })
    return view("closure.describe.purged", [], { runbook: true })
  }
  const until = closure.retain_until
  const open = until !== null && new Date(until).getTime() <= now.getTime()
  if (until && !open) {
    notes.push({ key: "closure.notes.purgeOpens", date: until })
  }
  return view(
    "closure.describe.closed",
    [
      { action: "reopen", enabled: ready },
      { action: "purge", enabled: ready && open },
    ],
    { runbook: true }
  )
}
