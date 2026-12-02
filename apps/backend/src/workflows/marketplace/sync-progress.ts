import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../../lib/logging"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteSync } from "./core"
import { reportIssues } from "./issues"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Rows of a shape we did not know, skipped by a read (security review O2):
 * counted in the log and told once as the job's issue (grouped by the
 * hour), the read itself gone on.
 */
export async function reportSkippedRows(
  container: Container,
  channel: MarketplaceChannelName,
  job: "questions" | "settlements" | "claims",
  skipped: number,
  at: Date
): Promise<void> {
  if (skipped <= 0) {
    return
  }
  logger.warn({ event: `marketplaces.${job}_rows_skipped`, channel, skipped })
  await reportIssues(
    container,
    channel,
    [
      {
        subject_type: "job",
        subject_id: job,
        trigger: "sync_stalled",
        issue: {
          code: "invalid_response",
          transient: false,
          text: `${String(skipped)} rows skipped: unknown shape`,
          severity: "warning",
        },
      },
    ],
    at
  )
}

/**
 * A read stopped part way (a page failed, the page ceiling reached): its
 * cursor kept at the end of the last whole window, so the next run goes on
 * from there and a long backlog is read over runs, not again from the
 * start (security review O2). The run itself is still noted a failure by
 * its caller.
 */
export async function keepCursorAt(
  container: Container,
  channel: MarketplaceChannelName,
  kind: "questions" | "settlements",
  at: Date
): Promise<void> {
  await noteSync(container, channel, kind, { ok: true }, at)
}
