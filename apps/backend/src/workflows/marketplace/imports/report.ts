import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../../lib/logging"
import type { IssueCode } from "../../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { notificationText } from "../../../lib/notifications/messages"
import type { IssueInput } from "../../../modules/marketplace/sql-core"
import { CHANNEL_NAMES, reportIssues } from "../issues"
import { marketplaceOf } from "../listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A finished import told (pazaryeri-standardi.md §3): each item not made,
 * still waiting for the shop's choice, or made without a picture is an
 * issue row of its own (the Issues tab, its "try again" works the item
 * again); the items made since are closed; one bell for the run with its
 * numbers. Never fails the run.
 */

const CHUNK = 200

interface ReportedItem {
  id: string
  title: string
  status: string
  action: string | null
  error_code: string | null
  reason_code: string
  warnings: unknown
}

const hasImageWarning = (warnings: unknown) =>
  Array.isArray(warnings) && warnings.includes("image_failed")

/** The item's issue, if it has one: failed, unresolved, or a picture refused. */
export function issueOf(item: ReportedItem): IssueInput | null {
  const base = {
    subject_type: "import" as const,
    subject_id: item.id,
    trigger: "import_failed" as const,
  }
  const issue = (code: IssueCode, remoteCode: string | null, severity: "error" | "warning") => ({
    ...base,
    issue: {
      code,
      transient: false,
      ...(remoteCode ? { remoteCode } : {}),
      // Our item's own title (cut by the scan); the panel shows it as text
      text: item.title.slice(0, 200),
      severity,
    },
  })
  if (item.status === "failed") {
    return issue("import_failed", item.error_code, "error")
  }
  if (item.status === "pending" && item.action === null) {
    return issue("import_conflict", item.reason_code, "warning")
  }
  if (item.status === "done" && hasImageWarning(item.warnings)) {
    return issue("import_image_failed", null, "warning")
  }
  return null
}

export async function reportRun(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  at: Date
): Promise<void> {
  const marketplace = marketplaceOf(container)
  try {
    const items = (await marketplace.listMarketplaceImportItems(
      { run_id: runId },
      {
        select: ["id", "title", "status", "action", "error_code", "reason_code", "warnings"],
        take: null,
      }
    )) as ReportedItem[]
    const issues = items.flatMap((item) => issueOf(item) ?? [])
    const settled = items.flatMap((item) =>
      item.status === "done" && !hasImageWarning(item.warnings) ? [item.id] : []
    )
    for (let start = 0; start < settled.length; start += CHUNK) {
      await marketplace.resolveIssues(
        channel,
        { subject_type: "import", subject_ids: settled.slice(start, start + CHUNK) },
        at
      )
    }
    for (let start = 0; start < issues.length; start += CHUNK) {
      await reportIssues(container, channel, issues.slice(start, start + CHUNK), at)
    }
    const counts = await marketplace.importCounts(runId)
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: "marketplaces.import_finished",
      resource_id: runId,
      resource_type: "marketplace_import_run",
      // Once a finish: a retried run tells again
      idempotency_key: `marketplaces.import_finished.${runId}.${String(at.getTime())}`,
      data: {
        kind: "marketplace_import",
        channel,
        market: DEFAULT_MARKET,
        run_id: runId,
        trigger: "import_finished",
        count: counts.done,
        created: counts.created_products,
        linked: counts.linked_products,
        failed: counts.failed,
        waiting: counts.unresolved,
        stock_waiting: counts.stock_mismatch,
        ...notificationText("marketplaces.import_finished", {
          channel: CHANNEL_NAMES[channel],
          count: counts.done,
        }),
      },
    })
  } catch (error) {
    logger.warn({ event: "marketplaces.import_report_failed", channel, err: errorSummary(error) })
  }
}

/**
 * A run the recovery job resumed too often (review O3): `failed` with
 * its reason, an issue on the run itself, and the run's own report (its
 * items' issues and the bell). Never throws. `import_scan_stale`: its scan
 * aged past `IMPORT_SCAN_MAX_AGE_MS` mid-run (verification ORTA-2).
 */
export async function giveUpRun(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  at: Date,
  reason: "import_stalled" | "import_scan_stale" = "import_stalled"
): Promise<void> {
  try {
    await marketplaceOf(container).updateMarketplaceImportRuns({
      id: runId,
      status: "failed",
      last_error: `marketplaces.${reason}`,
      finished_at: at,
    } as never)
    await reportIssues(
      container,
      channel,
      [
        {
          subject_type: "import",
          subject_id: runId,
          trigger: "import_failed",
          issue: {
            code: "import_failed",
            transient: false,
            remoteCode: reason,
            text: "",
            severity: "error",
          },
        },
      ],
      at
    )
  } catch (error) {
    logger.warn({ event: "marketplaces.import_give_up_failed", channel, err: errorSummary(error) })
    return
  }
  await reportRun(container, channel, runId, at)
}

/** A new scan's start: the earlier runs' items are gone from the shop's view, their issues closed. */
export async function closeImportIssues(
  container: Container,
  channel: MarketplaceChannelName,
  at: Date
): Promise<void> {
  try {
    await marketplaceOf(container).resolveIssues(channel, { subject_type: "import" }, at)
  } catch (error) {
    logger.warn({
      event: "marketplaces.import_issues_close_failed",
      channel,
      err: errorSummary(error),
    })
  }
}
