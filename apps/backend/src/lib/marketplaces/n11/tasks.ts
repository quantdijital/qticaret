import { z } from "@medusajs/framework/zod"
import { ProviderError } from "../../errors"
import type { MarketplaceIssue } from "../issues"
import type { BatchPoll } from "../listing"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"

/**
 * N11's product tasks (developer.n11.com, task-detail-sorgulama): a
 * product create or update and a price-stock update each answer
 * `{ id, type, status: IN_QUEUE | REJECT, reasons }`; the task's lines are
 * read with `POST /ms/product/task-details/page-query` `{ taskId,
 * pageable: { page, size } }`: the task PROCESSED, IN_QUEUE or REJECT, a
 * line SUCCESS or FAIL with its reasons. The page's field names around the
 * line (its stock code) are read leniently: `itemCode`, `stockCode` or
 * `sku.stockCode`, to be confirmed on a real account (F16).
 *
 * Money crosses here only: kuruş in, lira with two decimals out.
 */

/** The `integrator` N11 asks with every task. */
export const N11_INTEGRATOR = "QTicaret"

/** Kuruş to N11's lira: a dot and two decimals (a number with at most two). */
export const n11Lira = (kurus: number): number => Math.round(kurus) / 100

const reasonsSchema = z
  .array(z.union([z.string().max(2000), z.object({ message: z.string().max(2000) })]))
  .max(50)
  .nullish()

export const taskSchema = z.object({
  id: z.union([z.number().int(), z.string().min(1).max(100)]),
  type: z.string().max(60).nullish(),
  status: z.string().max(40).nullish(),
  reasons: reasonsSchema,
})

const lineSchema = z.object({
  itemCode: z.string().max(255).nullish(),
  stockCode: z.string().max(255).nullish(),
  sku: z
    .object({ stockCode: z.string().max(255).nullish() })

    .nullish(),
  status: z.string().max(40),
  reasons: reasonsSchema,
})

const detailSchema = z.object({
  status: z.string().max(40).nullish(),
  reasons: reasonsSchema,
  skus: z
    .object({
      content: z.array(lineSchema).max(1000).default([]),
      totalPages: z.number().int().nonnegative().default(1),
    })
    .nullish(),
})

const DOCUMENT = /belge|document/i

const textsOf = (reasons: z.infer<typeof reasonsSchema>): string[] =>
  (reasons ?? []).map((reason) => (typeof reason === "string" ? reason : reason.message))

/** A failed line's reasons as N11 wrote them; never empty (standard §3). */
export function n11ReasonsIssue(reasons: readonly string[]): MarketplaceIssue {
  const text = reasons.join("\n").trim() || "N11: FAIL"
  return {
    code: DOCUMENT.test(text) ? "needs_document" : "rejected",
    transient: false,
    text,
    severity: "error",
  }
}

/** A task N11 refused whole on submission: an error the shared push reads as `rejected`. */
export function taskRejected(reasons: z.infer<typeof reasonsSchema>): ProviderError {
  const text = textsOf(reasons).join("\n").trim()
  return new ProviderError({
    provider: "n11",
    providerCode: "error_task_rejected",
    retryable: false,
    providerMessage: text === "" ? "N11: REJECT" : text,
  })
}

/** Pages of a task's lines read at most (1000 lines, 100 a page). */
const DETAIL_PAGES = 10
const DETAIL_SIZE = 100

/**
 * A task's result; `done` false while N11 still has it queued, and while
 * the answer cannot be trusted line by line (review O1): a status we do
 * not know, a processed task with no line or a line without its stock
 * code. Unread for four hours, the shared jobs leave it to reconcile. A
 * task REJECT fails every line it carried (`rejectedAll`) with N11's
 * reasons, the lines it names with their own.
 */
export async function pollN11Task(
  api: N11Api,
  credentials: N11Credentials,
  ref: string
): Promise<BatchPoll> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(ref)) {
    throw new Error("n11: unknown task reference")
  }
  const items: BatchPoll["items"] = []
  let status = ""
  let reasons: string[] = []
  let unnamed = 0
  for (let page = 0; page < DETAIL_PAGES; page++) {
    const body = await api.request(credentials, "products", {
      method: "POST",
      path: ["ms", "product", "task-details", "page-query"],
      json: {
        taskId: /^\d+$/.test(ref) ? Number(ref) : ref,
        pageable: { page, size: DETAIL_SIZE },
      },
      schema: detailSchema,
    })
    status = body.status?.toUpperCase() ?? ""
    reasons = textsOf(body.reasons)
    if (status !== "PROCESSED" && status !== "REJECT") {
      return { done: false, items: [] }
    }
    for (const line of body.skus?.content ?? []) {
      const key = line.itemCode ?? line.stockCode ?? line.sku?.stockCode
      if (!key) {
        unnamed++
        continue
      }
      const ok = line.status.toUpperCase() === "SUCCESS"
      items.push({ key, ok, issues: ok ? [] : [n11ReasonsIssue(textsOf(line.reasons))] })
    }
    if (page + 1 >= (body.skus?.totalPages ?? 1)) {
      break
    }
  }
  if (status === "REJECT") {
    return { done: true, items, rejectedAll: n11ReasonsIssue(reasons) }
  }
  if (items.length === 0 || unnamed > 0) {
    return { done: false, items: [] }
  }
  return { done: true, items }
}
