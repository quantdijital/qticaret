import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflowId } from "@medusajs/medusa/core-flows"
import { eventually } from "./eventually"

/** A run Medusa's engine no longer works on; the runner waits for every other one. */
const FINISHED = ["not_started", "done", "reverted", "failed"]

/**
 * Medusa keeps each checkout's workflow record (`complete-cart`, `store: true`),
 * and the runner waits after every test until no record is unfinished
 * (`waitWorkflowExecutions`, no limit of its own). When checkouts race,
 * Medusa's in-memory engine (tests only; a shop runs the Redis one) now and
 * then leaves one record unfinished although every checkout has answered:
 * its last checkpoint is lost to its parallel steps' saves of the same
 * record. The runner then waited until its 240 s hook timeout (promotion
 * codes on CI 2026-11-27 and 2026-11-29; stock's last unit on CI 2026-12-07,
 * run 47759659977). Called once every racing checkout has settled and what
 * the race left (orders, reservations, uses) is checked: a record still
 * unfinished here is Medusa's bookkeeping only. It is printed, to tell what
 * Medusa left, and closed, so the test does not wait on it.
 */
export async function settleCheckoutRecords(container: MedusaContainer): Promise<void> {
  const engine = container.resolve(Modules.WORKFLOW_ENGINE)
  const open = () =>
    engine.listWorkflowExecutions({
      workflow_id: completeCartWorkflowId,
      state: { $nin: FINISHED },
    })
  // Ten seconds for a record still being written
  const left = await eventually(open, (rows) => rows.length === 0, 100)
  if (left.length === 0) {
    return
  }
  process.stderr.write(
    `complete-cart records left unfinished by the race: ${JSON.stringify(
      left.map((row) => ({
        transaction_id: row.transaction_id,
        state: row.state,
        steps: Object.fromEntries(
          Object.entries(
            (
              row.execution as {
                steps?: Record<string, { invoke?: unknown; compensate?: unknown }>
              }
            ).steps ?? {}
          ).map(([step, value]) => [step, [value.invoke, value.compensate]])
        ),
        errors: (row.context as { errors?: unknown } | null)?.errors,
      }))
    ).slice(0, 8000)}\n`
  )
  await container
    .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)("workflow_execution")
    .whereIn(
      "id",
      left.map((row) => row.id)
    )
    .update({ state: "failed" })
}
