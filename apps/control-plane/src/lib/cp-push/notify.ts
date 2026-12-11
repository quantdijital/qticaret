import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { sendAlertPushWorkflow } from "../../workflows/cp-push/send-alert"
import type { CpStaffAlert } from "./payload"
import { vapidOf } from "./vapid"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The one way the control plane tells its staff of a critical event
 * (adr/0094 Ek 2026-12-11), the shop's `createFeedAlerts` counterpart:
 * the panel already shows each of these events on its page (a shop's
 * health, its runs, the payments, the support desk); this pushes them to
 * the phones of the members whose role reads that page. Never the
 * caller's failure: it resolves once sent, or logs by code and resolves
 * (the event has happened and is recorded where it always was). A unit
 * test keeps `sendAlertPushWorkflow` called from here only.
 */
export async function notifyStaff(container: Container, alert: CpStaffAlert): Promise<void> {
  // Push off on this server (no VAPID pair): nothing to plan
  if (!vapidOf()) {
    return
  }
  try {
    await sendAlertPushWorkflow(container as MedusaContainer).run({ input: alert })
  } catch (error) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`cp.push_alert_failed ${JSON.stringify({ kind: alert.kind, err: codeSummary(error) })}`)
  }
}

/**
 * The same, not waited for: a request's answer (a shop's support message)
 * or a run's end does not wait on push services.
 */
export function notifyStaffLater(container: Container, alert: CpStaffAlert): void {
  void notifyStaff(container, alert)
}
