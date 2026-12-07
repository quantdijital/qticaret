import type { MedusaContainer } from "@medusajs/framework/types"
import { ProviderError } from "../../lib/errors"
import type { PagedPeopleSource } from "../../lib/migration/paged"
import type { MigrationSource, SourceCustomer, StepProgress } from "../../lib/migration/types"
import { migrateCustomers } from "./customers"
import type { CustomerCounts } from "./customers"
import {
  keepCursor,
  lastCursor,
  orderPageDone,
  orderRead,
  orderReadDone,
  startCursor,
} from "./cursor"
import type { PeopleCursor } from "./cursor"
import type { OrderCounts } from "./orders"
import type { KindCounts, ReportProblem, RunCounts } from "./report"
import type { RunKind } from "./kinds"
import { writeOrderPage } from "./run-people-orders"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Customers and orders of a paged source (WooCommerce) moved a page at a
 * time (adr/0042 §9): each page read, written and forgotten, so memory
 * stays one page whatever the shop's size. Where the run reached is kept
 * after every page (cursor.ts): a run that stops is continued by the next.
 * A stop the site caused (a budget spent, the site busy or out of reach,
 * every one a retryable error of the connection) ends the run as paused,
 * not failed: what was written stays, and `paused` names why.
 */

export interface PeopleRun {
  runId: string
  /** The run's own source name (`woocommerce`): its runs hold the cursor. */
  runSource: string
  apply: boolean
  since: Date | null
  takes: { customer: boolean; order: boolean }
  progress: { customer: StepProgress; order: StepProgress }
  problems: ReportProblem[]
}

export interface PeopleResult {
  customer: CustomerCounts
  /** Account-less customers made from guest orders (in `customer` too). */
  guests: number
  order: OrderCounts & { refused: number }
  /** The order read's change filter (ISO), null: every order. */
  ordersAfter: string | null
  /** Why the run stopped early (an error key), null when it finished. */
  paused: string | null
}

/** A stop the site caused: a later run continues (the budgets, a busy or unreachable site). */
const pausing = (error: unknown): error is ProviderError =>
  error instanceof ProviderError && error.retryable && error.providerCode.startsWith("woocommerce.")

const addCounts = <T extends object>(into: T, add: T) => {
  for (const [key, value] of Object.entries(add)) {
    if (typeof value === "number") {
      ;(into as Record<string, number>)[key] = ((into as Record<string, number>)[key] ?? 0) + value
    }
  }
}

export async function movePeoplePaged(
  container: Container,
  sourceId: string,
  paged: PagedPeopleSource,
  run: PeopleRun
): Promise<PeopleResult> {
  let cursor = startCursor(
    await lastCursor(container, run.runSource, sourceId),
    sourceId,
    run.since
  )
  const save = async (next: PeopleCursor) => {
    cursor = next
    if (run.apply) {
      await keepCursor(container, run.runId, cursor)
    }
  }
  const result: PeopleResult = {
    customer: { read: 0, created: 0, found: 0, skipped: 0, consents: 0 },
    guests: 0,
    order: { read: 0, added: 0, updated: 0, erased: 0, refused: 0 },
    ordersAfter: null,
    paused: null,
  }
  const writeCustomers = async (customers: readonly SourceCustomer[]) => {
    const done = await migrateCustomers(container, sourceId, run.runId, customers, run.apply, () =>
      Promise.resolve()
    )
    addCounts(result.customer, done.counts)
    run.problems.push(
      ...done.problems.map((problem) => ({ ...problem, kind: "customer" as const }))
    )
    return done.ids
  }

  try {
    if (run.takes.customer) {
      for await (const page of paged.customers(cursor.customer?.page ?? 1)) {
        run.problems.push(
          ...page.problems.map((problem) => ({ ...problem, kind: "customer" as const }))
        )
        await writeCustomers(page.items)
        await save({ ...cursor, customer: { page: page.page + 1 } })
        await run.progress.customer(page.page, page.totalPages ?? page.page)
      }
      await save({ ...cursor, customer: null })
    }
    if (run.takes.order) {
      const read = orderRead(cursor, new Date())
      result.ordersAfter = read.after?.toISOString() ?? null
      await save({ ...cursor, order: { ...cursor.order, open: read.open } })
      for await (const page of paged.orders(read.from, read.after)) {
        run.problems.push(
          ...page.problems.map((problem) => ({ ...problem, kind: "order" as const }))
        )
        result.order.refused += page.problems.length
        const written = await writeOrderPage(container, sourceId, paged, page.items, {
          apply: run.apply,
          problems: run.problems,
          writeCustomers,
        })
        result.guests += written.guests
        addCounts(result.order, written.counts)
        const newest = written.newest
        await save(orderPageDone(cursor, read.open, page.page, newest))
        await run.progress.order(page.page, page.totalPages ?? page.page)
      }
      await save(orderReadDone(cursor, read.open))
    }
  } catch (error) {
    if (!pausing(error)) {
      throw error
    }
    result.paused = error.providerCode
  }
  return result
}

/** What a paged source's run is given beside the source. */
export interface PagedRunOptions {
  /** The run's own source name (`woocommerce`): its runs hold the cursor. */
  runSource: string
  /** Orders placed before it are not read. */
  since: Date | null
}

/** run.ts's step for a paged source: its customers and orders moved, their counts kept. */
export async function movePeople(
  container: Container,
  source: MigrationSource,
  context: {
    runId: string
    apply: boolean
    takes: (kind: RunKind) => boolean
    keep: (kind: keyof RunCounts, values: Partial<KindCounts>) => Promise<void>
    problems: ReportProblem[]
    progress: PeopleRun["progress"]
    options: PagedRunOptions
  }
): Promise<PeopleResult> {
  const { takes, keep } = context
  if (!source.paged) {
    throw new Error("movePeople: a paged source")
  }
  const result = await movePeoplePaged(container, source.id, source.paged, {
    runId: context.runId,
    runSource: context.options.runSource,
    apply: context.apply,
    since: context.options.since,
    takes: { customer: takes("customer"), order: takes("order") },
    progress: context.progress,
    problems: context.problems,
  })
  if (takes("customer")) {
    const { read, created, found, skipped, consents } = result.customer
    await keep("customer", { read, created, found, skipped })
    await keep("consent", { read: consents, created: consents })
  }
  if (takes("order")) {
    const { read, added, updated, refused } = result.order
    await keep("order", {
      read: read + refused,
      created: added,
      updated,
      found: read - added - updated,
      skipped: refused,
    })
  }
  return result
}
