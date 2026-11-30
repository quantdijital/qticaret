import type { emailSendingIn } from "../../workflows/modules"

/** The calls `forgetForwarding` makes on the `email_sending` module. */
export type ForwardingRecords = Pick<
  ReturnType<typeof emailSendingIn>,
  | "listEmailForwardings"
  | "listEmailForwardTargets"
  | "listEmailForwardRoutes"
  | "listEmailForwardMessages"
  | "listEmailForwardCounters"
  | "deleteEmailForwardings"
  | "deleteEmailForwardTargets"
  | "deleteEmailForwardRoutes"
  | "deleteEmailForwardMessages"
  | "deleteEmailForwardCounters"
>

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

/**
 * A shop's forwarding records, every one, deleted for good (PR #582
 * security review O-3; KVKK, docs/kvkk-envanter.md): the setting row, the
 * sealed target addresses and their hashes, the routes, the forwarded
 * messages' ids and the day counters (which outlive a removed target on
 * purpose, but not the shop). Run by the teardown (`remove_email`); a
 * second run finds none.
 */
export async function forgetForwarding(
  sending: ForwardingRecords,
  tenantId: string
): Promise<void> {
  const only = { tenant_id: tenantId }
  const pick = { select: ["id"] }
  const [settings, targets, routes, messages, counters] = await Promise.all([
    sending.listEmailForwardings(only, pick),
    sending.listEmailForwardTargets(only, pick),
    sending.listEmailForwardRoutes(only, pick),
    sending.listEmailForwardMessages(only, pick),
    sending.listEmailForwardCounters(only, pick),
  ])
  await sending.deleteEmailForwardRoutes(ids(routes))
  await sending.deleteEmailForwardTargets(ids(targets))
  await sending.deleteEmailForwardMessages(ids(messages))
  await sending.deleteEmailForwardCounters(ids(counters))
  await sending.deleteEmailForwardings(ids(settings))
}
