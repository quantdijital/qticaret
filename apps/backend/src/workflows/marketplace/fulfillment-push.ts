import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { PackageRef } from "../../lib/marketplaces/adapter"
import { nextPushStep, shippingLines } from "../../lib/marketplaces/fulfillment"
import type { PushLine, PushStep } from "../../lib/marketplaces/fulfillment"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { PACKAGE_FIELDS } from "./fulfillment-queue"
import type { PackageRow } from "./fulfillment-queue"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * One step of a package told to its marketplace (T-P7a; pazaryeri.md §6
 * `pushPackageStatusWorkflow`): the row is marked first, the marketplace
 * call is the last step. A refused call undoes the mark, so the step stays
 * wanted and the job tries it again; a call that went through is never
 * "undone" on the marketplace (Trendyol's statuses only go forward).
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

type Saved = Pick<
  PackageRow,
  "id" | "last_pushed_status" | "push_target" | "push_attempts" | "push_error" | "push_retry_after"
>

export const markPackagePushedStep = createStep(
  "marketplace-mark-package-pushed",
  async (input: PushPackageInput, { container }) => {
    const row = await packageRow(container, input.package_id)
    if (!row) {
      throw new Error("marketplaces: package not found")
    }
    const saved: Saved = {
      id: row.id,
      last_pushed_status: row.last_pushed_status,
      push_target: row.push_target,
      push_attempts: row.push_attempts,
      push_error: row.push_error,
      push_retry_after: row.push_retry_after,
    }
    const after = { ...row, last_pushed_status: input.step }
    await marketplaceOf(container).updateMarketplacePackages({
      id: row.id,
      last_pushed_status: input.step,
      push_attempts: 0,
      push_error: null,
      push_retry_after: null,
      // Nothing left to tell: the row leaves the queue
      ...(nextPushStep(after) === null ? { push_target: null } : {}),
    })
    return new StepResponse(row, saved)
  },
  async (saved: Saved | undefined, { container }) => {
    if (!saved) {
      return
    }
    await marketplaceOf(container).updateMarketplacePackages({
      ...saved,
      push_retry_after: saved.push_retry_after ? new Date(saved.push_retry_after) : null,
    })
  }
)

/** The marketplace call; last, and with nothing to undo there. */
export const sendPackageStepStep = createStep(
  "marketplace-send-package-step",
  async (input: { row: PackageRow; push: PushPackageInput }, { container }) => {
    const { row, push } = input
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

export const pushMarketplacePackageWorkflow = createWorkflow(
  "marketplace-push-package",
  (input: PushPackageInput) => {
    const row = markPackagePushedStep(input)
    const sent = sendPackageStepStep(
      transform({ row, input }, ({ row, input }) => ({ row, push: input }))
    )
    return new WorkflowResponse(sent)
  }
)
