import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Where a paged source's runs have read to (adr/0042 §9), kept beside the
 * run's counts (`migration_run.counts._cursor`, no table of its own): each
 * applied run writes it after every page it writes, so a run that stopped
 * (a budget, a busy site, a crash) is continued by the next one from the
 * page it reached, and a run after a finished one reads only the orders
 * changed since.
 *
 * Orders are read oldest id first. A change on the site never moves an
 * order already passed to a later page; it only lets an older order into
 * the filter behind the reader. So a finished read's mark is the time it
 * began (or the newest `date_modified_gmt` it saw, the earlier of the two),
 * and the next read takes what changed after it less a day (clock skew
 * between the site and here, a change written as the read began). A read
 * continued over several runs keeps its first run's start as its mark.
 * Customers have no change filter: they are read whole every run, matched
 * by key; only a stopped read of them resumes from its page.
 */

const OVERLAP_MS = 24 * 60 * 60 * 1000
const at = z.iso.datetime()

const cursorSchema = z.object({
  v: z.literal(1),
  source: z.string().max(500),
  /** The owner's start date the reads were made with (ISO), null for none. */
  since: at.nullable(),
  /** A customer read in progress: the next page to read. */
  customer: z.object({ page: z.number().int().min(1) }).nullable(),
  order: z.object({
    /** A finished read's mark: the next fresh read takes orders changed after it, less a day. */
    done_after: at.nullable(),
    /** A read in progress: its start, the change filter it reads with, the next page. */
    open: z
      .object({ started_at: at, after: at.nullable(), page: z.number().int().min(1) })
      .nullable(),
    /** The newest `date_modified_gmt` written, over every run. */
    high_water: at.nullable(),
  }),
})
export type PeopleCursor = z.infer<typeof cursorSchema>

// The runs looked through for the last cursor of the source
const LOOK_BACK = 50

/** The source's last kept cursor; none before its first applied run. */
export async function lastCursor(
  container: Container,
  runSource: string,
  sourceId: string
): Promise<PeopleCursor | null> {
  const runs = await container
    .resolve<MigrationModuleService>(MIGRATION_MODULE)
    .listMigrationRuns(
      { source: runSource, mode: "apply" },
      { select: ["counts"], order: { created_at: "DESC" }, take: LOOK_BACK }
    )
  for (const run of runs) {
    const parsed = cursorSchema.safeParse((run.counts as Record<string, unknown>)["_cursor"])
    if (parsed.success && parsed.data.source === sourceId) {
      return parsed.data
    }
  }
  return null
}

/**
 * The cursor this run starts from: the last one, unless the owner's start
 * date changed. A later start date keeps the finished mark (it reads less);
 * an earlier or no start date reads every order again (those before the
 * old date were never read). A read in progress is continued only with the
 * same start date, whose pages it counted.
 */
export function startCursor(
  last: PeopleCursor | null,
  sourceId: string,
  since: Date | null
): PeopleCursor {
  const wanted = since?.toISOString() ?? null
  if (!last) {
    return {
      v: 1,
      source: sourceId,
      since: wanted,
      customer: null,
      order: { done_after: null, open: null, high_water: null },
    }
  }
  if (last.since === wanted) {
    return last
  }
  const narrower = wanted !== null && (last.since === null || wanted > last.since)
  return {
    ...last,
    since: wanted,
    order: {
      done_after: narrower ? last.order.done_after : null,
      open: null,
      high_water: last.order.high_water,
    },
  }
}

/** The order read this run makes: continued, or a fresh one from the finished mark less a day. */
export function orderRead(
  cursor: PeopleCursor,
  now: Date
): { from: number; after: Date | null; open: NonNullable<PeopleCursor["order"]["open"]> } {
  const open = cursor.order.open
  if (open) {
    return { from: open.page, after: open.after ? new Date(open.after) : null, open }
  }
  const after = cursor.order.done_after
    ? new Date(new Date(cursor.order.done_after).getTime() - OVERLAP_MS)
    : null
  return {
    from: 1,
    after,
    open: { started_at: now.toISOString(), after: after?.toISOString() ?? null, page: 1 },
  }
}

const earlier = (a: string, b: string | null): string => (b !== null && b < a ? b : a)
const later = (a: string | null, b: string | null): string | null =>
  a === null ? b : b === null ? a : a > b ? a : b

/** An order page written: the next page, the newest change seen. */
export const orderPageDone = (
  cursor: PeopleCursor,
  open: NonNullable<PeopleCursor["order"]["open"]>,
  page: number,
  newest: string | null
): PeopleCursor => ({
  ...cursor,
  order: {
    ...cursor.order,
    open: { ...open, page: page + 1 },
    high_water: later(cursor.order.high_water, newest),
  },
})

/** The order read finished: its mark, nothing open. */
export const orderReadDone = (
  cursor: PeopleCursor,
  open: NonNullable<PeopleCursor["order"]["open"]>
): PeopleCursor => ({
  ...cursor,
  order: {
    ...cursor.order,
    done_after: earlier(open.started_at, cursor.order.high_water),
    open: null,
  },
})

export async function keepCursor(
  container: Container,
  runId: string,
  cursor: PeopleCursor
): Promise<void> {
  await container.resolve<MigrationModuleService>(MIGRATION_MODULE).keepCursor(runId, cursor)
}
