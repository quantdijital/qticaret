import type { MedusaContainer } from "@medusajs/framework/types"
import { ConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { currentInstance, gateRefusal } from "../../lib/marketplaces/gate"
import type { ChannelWork } from "../../lib/marketplaces/gate"
import { authTriggerOf, issueOf } from "../../lib/marketplaces/issues"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import type MarketplaceModuleService from "../../modules/marketplace/service"
import { reportIssues } from "./issues"

type Container = Pick<MedusaContainer, "resolve">

const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

/**
 * The shared core's checks around every channel call (docs/entegrasyonlar/
 * pazaryeri-standardi.md §3, adr/0092 §7, §10).
 */

/**
 * Refuses the work (409 `marketplaces.<why>`) when this instance is not the
 * one the account was connected on, the channel is suspended for its
 * account, or paused for this kind of work.
 */
export async function assertRunnable(
  container: Container,
  channel: MarketplaceChannelName,
  work: ChannelWork
): Promise<void> {
  const gate = await marketplaceOf(container).gate(channel)
  const refusal = gateRefusal(gate, currentInstance(), work)
  if (refusal) {
    throw new ConflictError(`marketplaces.${refusal}`)
  }
}

/** Every kind's sync interval in minutes: "stalled" is three of them without a success. */
export const SYNC_INTERVALS = {
  catalog: 7 * 24 * 60,
  listings: 30,
  orders: 5,
  stock: 5,
  // The package statuses (T-P7a): every two minutes
  fulfillment: 2,
  // The claims (T-P8): every five minutes
  claims: 5,
  // Customer questions every 15 minutes, the settlement statement daily (T-P9)
  questions: 15,
  settlements: 24 * 60,
} as const
export type SyncKind = keyof typeof SYNC_INTERVALS

/** Notes a kind's sync; never fails the work it describes. */
export async function noteSync(
  container: Container,
  channel: MarketplaceChannelName,
  kind: SyncKind,
  outcome: { started: true } | { ok: true } | { error: string },
  at: Date = new Date()
): Promise<void> {
  try {
    await marketplaceOf(container).noteSync(
      { channel, kind, interval_minutes: SYNC_INTERVALS[kind] },
      outcome,
      at
    )
  } catch (error) {
    logger.warn({ event: "marketplaces.sync_note_failed", channel, kind, err: errorSummary(error) })
  }
}

/**
 * A call that failed: a 401 or 403 adds to the channel's streak (five in a
 * row over fifteen minutes suspend it, standard §3) and the suspension is
 * told once as the account's issue. Other failures are their caller's.
 */
export async function noteCallFailed(
  container: Container,
  channel: MarketplaceChannelName,
  error: unknown,
  at: Date = new Date()
): Promise<void> {
  const issue = issueOf(error)
  const trigger = authTriggerOf(issue.code)
  if (!trigger) {
    return
  }
  try {
    const { newly } = await marketplaceOf(container).noteAuthFailure(channel, at)
    if (newly) {
      await reportIssues(
        container,
        channel,
        [{ subject_type: "account", subject_id: channel, trigger, issue }],
        at
      )
    }
  } catch (caught) {
    logger.warn({ event: "marketplaces.auth_note_failed", channel, err: errorSummary(caught) })
  }
}

/** A call that worked: the streak ends; a suspended channel opens and its account issues close. */
export async function noteCallWorked(
  container: Container,
  channel: MarketplaceChannelName,
  at: Date = new Date()
): Promise<void> {
  try {
    const marketplace = marketplaceOf(container)
    if (await marketplace.noteAuthSuccess(channel)) {
      await marketplace.resolveIssues(channel, { subject_type: "account" }, at)
    }
  } catch (error) {
    logger.warn({ event: "marketplaces.auth_note_failed", channel, err: errorSummary(error) })
  }
}
