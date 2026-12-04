import { randomUUID } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"
import { serverErrorMessage } from "../../../lib/errors/messages"
import { errorSummary, logger } from "../../../lib/logging"
import { XLSX_MIME, writeXlsx } from "../../../lib/sheets"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import { MIGRATION_MODULE } from "../../../modules/migration"
import type MigrationModuleService from "../../../modules/migration/service"
import { openSource } from "../../migration/open-source"
import { reportSheets } from "../../migration/report"
import { linkCounts, migrationLinkSheet, settleMigratedLinks } from "../../migration/links"
import { addedKinds, groupProblems, withDependencies } from "../../migration/kinds"
import { omittedOf } from "../../migration/problems"
import { REFRESH_KINDS, runRefresh } from "../../migration/refresh"
import { runMigration } from "../../migration/run"
import type { PeopleResult } from "../../migration/run-people"
import {
  WOOCOMMERCE_KINDS,
  chosenKinds,
  pagedRunOf,
  wooCommerceReportRows,
  wooCommerceSummary,
} from "../../migration/woocommerce-run"
import { migrationRunInput as input } from "./migration-run-input"
import type { JobType } from "./types"

export {
  CATEGORY_BASE,
  CUSTOMER_FILE_PREFIX,
  MIGRATION_FILE_PREFIX,
  WORDPRESS_FILE_PREFIX,
} from "./migration-run-input"
export type { MigrationRunInput } from "./migration-run-input"
/** What a WooCommerce run moves: its customers (guests with their orders) and orders. */
export { WOOCOMMERCE_KINDS }
/** What a run may refresh alone of what runs moved before (refresh.ts). */
export { REFRESH_KINDS }
// The completions that write texts: their links to the old site are pointed here after
const TEXT_REFRESH: ReadonlySet<string> = new Set(["descriptions", "post_images"])

/**
 * A shop's old platform moved here, or a dry run of it (F14, adr/0042 §9):
 * queued by `POST /admin/migrations` (a bundle or a WordPress export it stored) or
 * `POST /admin/migrations/shopify`, never through the generic jobs route.
 * It writes products, so it runs apart from an import or a bulk edit. A
 * bundle holds the shop's customers: it is deleted however the run ends,
 * and the job and its report are the owner's. A run is kept with its
 * counts as each kind ends; applying is in the audit log as it starts and
 * ends.
 */
export const migrationRun: JobType<z.infer<typeof input>> = {
  input,
  singleton: true,
  group: "catalog.write",
  resultTtlDays: 7,
  // The report names source records by their keys, and a source may key customers by e-mail
  containsPersonalData: true,
  ownerOnly: true,
  internal: true,
  execute: async ({ container, job, progress, resultFile }, values) => {
    const { mode, defaults } = values
    const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
    const audit = container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
    // A file holds the shop's customers: gone however the run ends, even before it begins
    const dropSource = async () => {
      if (
        values.source === "bundle" ||
        values.source === "customers" ||
        values.source === "wordpress"
      ) {
        await container
          .resolve(Modules.FILE)
          .deleteFiles(values.source_file_id)
          .catch((error: unknown) => {
            logger.warn({ event: "migration.source_kept", jobId: job.id, err: errorSummary(error) })
          })
      }
    }
    const run = await migration
      .createMigrationRuns({
        source: values.source,
        mode,
        job_id: job.id,
        started_by: job.requested_by,
      })
      .catch(async (error: unknown) => {
        await dropSource()
        throw error
      })
    // The last progress, told again while a source works out of sight: the heartbeat
    let last = 0
    const report = (percent: number) => {
      last = percent
      return progress(percent)
    }
    try {
      const { source, digest, wordpress, legacy, woocommerce } = await openSource(
        container,
        values,
        () => progress(last)
      )
      const record = async (action: string, changes: Record<string, unknown>) => {
        await audit.record({
          kind: "system",
          action: `migration.${action}`,
          actor_type: job.requested_by ? "user" : "system",
          actor_id: job.requested_by,
          resource_type: "async_job",
          resource_id: job.id,
          changes: { ...changes, source: source.id, ...(digest ? { file_sha256: digest } : {}) },
        })
      }
      // A completion takes one part of what moved and nothing else (refresh.ts)
      const { refresh } = values
      const kinds = withDependencies(chosenKinds(values))
      if (mode === "apply") {
        await record("started", {
          run_id: run.id,
          ...(refresh.length > 0 ? { refresh } : { kinds }),
          ...(values.source === "woocommerce" ? { since: values.since } : {}),
        })
      }
      const [only] = refresh
      const outcome = only
        ? await runRefresh(container, source, run.id, mode, only, report, legacy)
        : await runMigration(
            container,
            source,
            run.id,
            mode,
            defaults,
            {
              progress: report,
              origin: { job_id: job.id, actor_id: job.requested_by },
              audit: (action, changes) =>
                mode === "apply" ? record(action, changes) : Promise.resolve(),
            },
            kinds,
            pagedRunOf(values)
          )
      const { counts, productRows, problems } = outcome
      const { people } = outcome as { people?: PeopleResult }
      // A stop the site caused (a budget, busy): what moved stays, a later run continues (cursor.ts)
      const paused = people?.paused ?? null
      // adr/0042 Ek 2026-11-05: the records' old paths answer at once, the moved texts' links
      // to the old site point here (a refresh rewrote descriptions from the source again)
      // Not the run's to fail: what moved stays, and the content link job can be run later
      const links =
        mode === "apply" &&
        (refresh.length > 0
          ? refresh.some((kind) => TEXT_REFRESH.has(kind))
          : kinds.includes("url"))
          ? await settleMigratedLinks(container, source.id).catch((error: unknown) => {
              logger.warn({
                event: "migration.links_failed",
                jobId: job.id,
                err: errorSummary(error),
              })
              return null
            })
          : null
      if (mode === "apply") {
        await record("finished", {
          run_id: run.id,
          counts,
          ...(paused ? { paused } : {}),
          ...(links ? { links: linkCounts(links) } : {}),
        })
      }
      const file = await resultFile(`gecis-rapor-${randomUUID()}.xlsx`, XLSX_MIME)
      // A WooCommerce run's block: what it read but did not move, its read's bounds, a pause
      const wooBlock =
        woocommerce && values.source === "woocommerce"
          ? wooCommerceSummary(woocommerce(), people, values.since)
          : null
      // Problem rows past the run's cap: counted by reason, not listed (problems.ts)
      const omitted = omittedOf(problems).reduce((sum, group) => sum + group.count, 0)
      const sheets = reportSheets(
        mode,
        counts,
        productRows,
        problems,
        links ? migrationLinkSheet(links) : null,
        [
          ...(wooBlock ? wooCommerceReportRows(wooBlock) : []),
          ...(omitted > 0 ? [["Listelenmeyen not", omitted]] : []),
        ]
      )
      for await (const chunk of writeXlsx(sheets)) {
        await file.write(chunk as Buffer)
      }
      await migration.updateMigrationRuns({
        id: run.id,
        status: "done",
        finished_at: new Date(),
        ...(paused ? { error_code: "paused" } : {}),
      })
      // A WordPress run's block: its descriptive attributes and what does not move (the panel's)
      return {
        summary: {
          run_id: run.id,
          mode,
          counts,
          ...(links ? { links: linkCounts(links) } : {}),
          ...(refresh.length > 0
            ? { refresh }
            : { kinds, added_kinds: addedKinds(values.kinds, kinds) }),
          ...(refresh.length === 0 && wordpress ? { wordpress } : {}),
          ...(wooBlock ? { woocommerce: wooBlock } : {}),
          ...(omitted > 0 ? { problems_omitted: omitted } : {}),
          // adr/0042 Ek 2026-11-27: the problems by reason, for the panel; every row is in the report
          problems: groupProblems(problems).map((group) => ({
            ...group,
            message: serverErrorMessage(group.key, "tr"),
          })),
        },
      }
    } catch (error) {
      await migration
        .updateMigrationRuns({ id: run.id, status: "failed", finished_at: new Date() })
        .catch(() => undefined)
      throw error
    } finally {
      await dropSource()
    }
  },
}
