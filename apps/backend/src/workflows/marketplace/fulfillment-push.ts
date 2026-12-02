import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { PackageRef } from "../../lib/marketplaces/adapter"
import { nextPushStep, shippingLines } from "../../lib/marketplaces/fulfillment"
import type { PushLine, PushStep } from "../../lib/marketplaces/fulfillment"
import { pushAbilityOf } from "../../lib/marketplaces/registry"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { PACKAGE_FIELDS } from "./fulfillment-queue"
import type { PackageRow } from "./fulfillment-queue"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * One step of a package told to its marketplace (T-P7a; pazaryeri.md §6
 * `pushPackageStatusWorkflow`): the marketplace call, then the row marked
 * told. A refused call marks nothing: the step stays wanted and the job
 * tries it again.
 */

export interface PushPackageInput {
  package_id: string
  channel: MarketplaceChannelName
  step: PushStep
}

export async function packageRow(container: Container, id: string): Promise<PackageRow | null> {
  const [row] = (await marketplaceOf(container).listMarketplacePackages(
    { id },
    { select: [...PACKAGE_FIELDS], take: 1 }
  )) as unknown as PackageRow[]
  return row ?? null
}

/** The package as a status call carries it: its id and what still ships of each line. */
export async function packageRefOf(container: Container, row: PackageRow): Promise<PackageRef> {
  const lines = (await marketplaceOf(container).listMarketplaceOrderLines(
    { marketplace_package_id: row.id },
    { select: ["remote_line_id", "quantity", "cancelled_quantity"] }
  )) as unknown as PushLine[]
  return { remotePackageId: row.remote_package_id, lines: shippingLines(lines) }
}

/**
 * The marketplace call, first (review D2): only a call that went through
 * marks the row, so a crash between the two leaves the step wanted, never
 * marked as told when it was not. A step told twice after such a crash is
 * the lesser harm, and the next order read shows the marketplace's stage,
 * which counts as told (`nextPushStep`). Nothing to undo there: Trendyol's
 * statuses only go forward.
 */
export const sendPackageStepStep = createStep(
  "marketplace-send-package-step",
  async (push: PushPackageInput, { container }) => {
    const row = await packageRow(container, push.package_id)
    if (!row) {
      throw new Error("marketplaces: package not found")
    }
    const adapter = await openAdapter(container, push.channel)
    const market = { market: DEFAULT_MARKET }
    const ref = await packageRefOf(container, row)
    if (push.step === "picking") {
      if (!adapter.acknowledge) {
        throw new Error(`marketplaces: ${push.channel} has no package status`)
      }
      await adapter.acknowledge(market, ref)
    } else if (push.step === "invoiced") {
      if (!adapter.markInvoiced || !row.invoice_number) {
        throw new Error(`marketplaces: ${push.channel} cannot take the invoice number`)
      }
      await adapter.markInvoiced(market, ref, row.invoice_number)
    } else {
      if (!adapter.setTracking || !row.own_tracking_number) {
        throw new Error(`marketplaces: ${push.channel} cannot take a tracking number`)
      }
      await adapter.setTracking(market, ref, row.carrier_name ?? "", row.own_tracking_number)
    }
    return new StepResponse({ sent: push.step })
  }
)

/** The row marked told, last; read again (the run holds the channel's key, the queue waits for it). */
export const markPackagePushedStep = createStep(
  "marketplace-mark-package-pushed",
  async (input: PushPackageInput, { container }) => {
    const row = await packageRow(container, input.package_id)
    if (!row) {
      throw new Error("marketplaces: package not found")
    }
    const after = { ...row, last_pushed_status: input.step }
    await marketplaceOf(container).updateMarketplacePackages({
      id: row.id,
      last_pushed_status: input.step,
      push_attempts: 0,
      push_error: null,
      push_retry_after: null,
      // Nothing left to tell: the row leaves the queue
      ...(nextPushStep(after, pushAbilityOf(input.channel)) === null ? { push_target: null } : {}),
    })
    return new StepResponse({ sent: input.step })
  }
)

export const pushMarketplacePackageWorkflow = createWorkflow(
  "marketplace-push-package",
  (input: PushPackageInput) => {
    sendPackageStepStep(input)
    const marked = markPackagePushedStep(input)
    return new WorkflowResponse(marked)
  }
)
