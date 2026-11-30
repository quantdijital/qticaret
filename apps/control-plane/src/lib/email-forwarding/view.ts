import type { MedusaContainer } from "@medusajs/framework/types"
import type { EmailForwardMxState, EmailForwardingView } from "@qticaret/types/control-plane"
import { emailSendingIn } from "../../workflows/modules"
import { forwardingSetup } from "./env"
import { inboundMxRecord, readMxState } from "./mx"
import type { MxResolver } from "./mx"
import { loadForwarding } from "./store"
import type { LoadedForwarding } from "./store"
import { maskAddress } from "./codes"
import { openAddress } from "./targets"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A shop's forwarding as its panel sees it (docs/27 M6): the domain, whether
 * its sender is verified, the MX now (read from DNS, kept five minutes in
 * this process) with the record to add, on/off, the catch-all, the targets
 * masked and the routes, today's forwards against the cap. Null when
 * forwarding is off on this control plane or the shop has no sender yet.
 */

const MX_CACHE_MS = 5 * 60 * 1000
const MX_CACHE_MAX = 5_000
const mxKept = new Map<string, { at: number; state: EmailForwardMxState }>()
let testResolver: MxResolver | undefined

/** The domain's MX state, from the cache unless `fresh`. */
export async function mxStateOf(
  domain: string,
  region: string,
  options: { fresh?: boolean; resolver?: MxResolver; now?: number } = {}
): Promise<EmailForwardMxState> {
  const now = options.now ?? Date.now()
  const kept = mxKept.get(domain)
  if (!options.fresh && kept && now - kept.at < MX_CACHE_MS) {
    return kept.state
  }
  const state = await readMxState(domain, region, options.resolver ?? testResolver)
  mxKept.delete(domain)
  mxKept.set(domain, { at: now, state })
  while (mxKept.size > MX_CACHE_MAX) {
    const oldest = mxKept.keys().next()
    if (oldest.done) {
      break
    }
    mxKept.delete(oldest.value)
  }
  return state
}

/** Tests only: DNS answered by `resolver` (undefined: the real one), the cache emptied. */
export function useMxResolver(resolver: MxResolver | undefined): void {
  testResolver = resolver
  mxKept.clear()
}

export async function viewOf(
  container: Container,
  loaded: LoadedForwarding | null,
  now: Date
): Promise<EmailForwardingView> {
  const setup = forwardingSetup()
  if (!setup || !loaded?.sender) {
    return { forwarding: null }
  }
  const { sender } = loaded
  const region = setup.relay.account.region
  const verified = sender.status === "verified"
  const mx = verified ? await mxStateOf(sender.domain, region) : "unknown"
  const targets = await Promise.all(
    loaded.targets.map(async (target) => ({
      id: target.id,
      address_masked: maskAddress(
        await openAddress(loaded.tenantId, target.address_sealed).catch(() => "")
      ),
      status: target.status,
      stopped: target.stopped_reason,
    }))
  )
  return {
    forwarding: {
      domain: sender.domain,
      sender_ready: verified,
      mx: { state: mx, records: [inboundMxRecord(sender.domain, region)] },
      enabled: loaded.row?.enabled ?? false,
      auto_off: loaded.row?.auto_off_reason ?? null,
      catch_all_target_id: loaded.row?.catch_all_target_id ?? null,
      targets,
      routes: loaded.routes,
      daily_cap: setup.dailyCap,
      forwarded_today: await emailSendingIn(container).readForwardCount({
        tenantId: loaded.tenantId,
        scope: "forwards",
        day: now.toISOString().slice(0, 10),
      }),
    },
  }
}

export async function emailForwardingView(
  container: Container,
  tenantId: string,
  now: Date = new Date()
): Promise<EmailForwardingView> {
  return viewOf(container, await loadForwarding(container, tenantId), now)
}
