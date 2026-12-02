import type { Capabilities, PackageStage } from "./adapter"
import { CLOSED_STAGES } from "./stages"

/**
 * A marketplace package's way out (T-P7a; docs/entegrasyonlar/pazaryeri.md
 * §5 "Yerine getirme kuralları", pazaryeri-standardi.md §2): what we tell
 * the marketplace, in order, and how the parcel travels.
 *
 * - `picking`: the package is being prepared. Sent once, when the shop
 *   starts it on the order screen or packs the parcel (its fulfillment,
 *   the label's step), whichever is first; never on import.
 * - `invoiced`: with the invoice's number, after `picking` (Trendyol takes
 *   only Picking → Invoiced). The number comes from the order screen here;
 *   our e-invoice's own number and the invoice link are T-P7b.
 * - `tracking`: the shop's own carrier's tracking number, when the parcel
 *   is handed over (Medusa's shipment). A marketplace's agreed carrier
 *   needs no call: the marketplace made the number and its carrier reports
 *   the parcel.
 *
 * Cancels, "not supplied" and claims are T-P8; a package split is read by
 * the order poll (`superseded_by`) and the old package is pushed no more.
 */

export const FULFILLMENT_MODES = ["marketplace_label", "own_carrier"] as const
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number]

export const isFulfillmentMode = (value: unknown): value is FulfillmentMode =>
  typeof value === "string" && (FULFILLMENT_MODES as readonly string[]).includes(value)

export const PUSH_STEPS = ["picking", "invoiced", "tracking"] as const
export type PushStep = (typeof PUSH_STEPS)[number]

/** The modes a channel can take (standard §1): the panel shows the rest closed, a save refuses them. */
export function supportedFulfillmentModes(
  capabilities: Pick<Capabilities, "ownCarrier">
): FulfillmentMode[] {
  return capabilities.ownCarrier === "with_tracking"
    ? ["marketplace_label", "own_carrier"]
    : ["marketplace_label"]
}

const STEP_RANK: Readonly<Record<PushStep, number>> = { picking: 1, invoiced: 2, tracking: 3 }

/** How far the marketplace itself already is: a package read as invoiced needs no Picking. */
const STAGE_RANK: Readonly<Partial<Record<PackageStage, number>>> = {
  awaiting: 0,
  created: 0,
  picking: 1,
  invoiced: 2,
}

const rankOf = (step: string | null | undefined): number =>
  step && Object.hasOwn(STEP_RANK, step) ? STEP_RANK[step as PushStep] : 0

export const isPushStep = (value: unknown): value is PushStep =>
  typeof value === "string" && Object.hasOwn(STEP_RANK, value)

/** The higher of two wanted steps: a later request never lowers what is already wanted. */
export function higherStep(a: string | null | undefined, b: PushStep): PushStep {
  return rankOf(a) > rankOf(b) && isPushStep(a) ? a : b
}

export interface PackagePushState {
  /** As the marketplace was last read. */
  stage: string
  last_pushed_status: string | null
  push_target: string | null
  invoice_number: string | null
  own_tracking_number: string | null
  fulfillment_mode: string | null
  superseded_by: string | null
}

/**
 * The next call a package needs, or null when there is none: a split,
 * closed (cancelled, not supplied) or shipped package is told nothing; an
 * awaiting one is not yet the shop's to prepare. Each step is sent once
 * (`last_pushed_status`); a stage the marketplace already shows counts as
 * sent. `invoiced` waits for its number and `tracking` for the shop's own
 * carrier's: without them the package stops at the step before. A channel
 * without an invoiced status (`can.packageInvoiced` false, N11) stops after
 * Picking.
 */
export function nextPushStep(
  state: PackagePushState,
  can: Pick<Capabilities, "packageInvoiced"> = {}
): PushStep | null {
  const stage = state.stage as PackageStage
  if (state.superseded_by || CLOSED_STAGES.has(stage) || stage === "awaiting") {
    return null
  }
  const reached = STAGE_RANK[stage]
  if (reached === undefined) {
    // Shipped, delivered, returned or a word we do not know: nothing left to tell
    return null
  }
  const target = rankOf(state.push_target)
  const done = Math.max(rankOf(state.last_pushed_status), reached)
  if (target === 0) {
    return null
  }
  if (done < 1) {
    return "picking"
  }
  if (target >= 2 && done < 2 && state.invoice_number && can.packageInvoiced !== false) {
    return "invoiced"
  }
  if (
    target >= 3 &&
    done < 3 &&
    state.fulfillment_mode === "own_carrier" &&
    state.own_tracking_number
  ) {
    return "tracking"
  }
  return null
}

/** Attempts before a failing push is told to the shop (standard §3 `fulfillment_push_failed`). */
export const PUSH_ATTEMPTS_TO_TELL = 3

/** Attempts after which a failing push stops until the shop tries it again (review D1). */
export const PUSH_ATTEMPTS_MAX = 8

/**
 * A stopped push's "next try": far enough that the job never picks it.
 * The order screen's "Yeniden dene", or the shop's next act on the order,
 * makes it due again.
 */
export const PUSH_PARKED_AT = new Date("9999-12-31T00:00:00.000Z")

export const isPushParked = (retryAfter: Date | string | null | undefined): boolean =>
  retryAfter !== null &&
  retryAfter !== undefined &&
  new Date(retryAfter).getTime() >= PUSH_PARKED_AT.getTime()

/**
 * When a failed push is tried again: 2 minutes doubling, at most an hour;
 * never by itself after a refusal that waiting will not change (`permanent`)
 * or the `PUSH_ATTEMPTS_MAX`th failure.
 */
export function pushRetryAfter(attempts: number, at: Date, permanent = false): Date {
  if (permanent || attempts >= PUSH_ATTEMPTS_MAX) {
    return PUSH_PARKED_AT
  }
  const minutes = Math.min(60, 2 ** Math.max(0, attempts))
  return new Date(at.getTime() + minutes * 60 * 1000)
}

/** A package's line as the marketplace takes it in a status call: what still ships. */
export interface PushLine {
  remote_line_id: string
  quantity: number
  cancelled_quantity: number
}

export function shippingLines(lines: readonly PushLine[]) {
  return lines
    .map((line) => ({
      remoteLineId: line.remote_line_id,
      quantity: line.quantity - line.cancelled_quantity,
    }))
    .filter((line) => line.quantity > 0)
}

/** An invoice number as a marketplace takes it: letters, digits and a few marks (Trendyol: GIB's 16). */
export const INVOICE_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_\-/]{0,49}$/

/** A tracking number: letters and digits, a dash at most (no spaces, no markup). */
export const TRACKING_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{3,49}$/
