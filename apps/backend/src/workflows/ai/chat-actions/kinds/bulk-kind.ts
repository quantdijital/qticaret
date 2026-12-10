import { z } from "@medusajs/framework/zod"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import { MAX_ACTION_TARGETS, STALE } from "../../../../lib/ai/chat/actions/types"
import type {
  ActionContext,
  ActionKind,
  ActionKindDef,
  ActionOutcome,
  ActionPreview,
  ProposalRefusal,
} from "../../../../lib/ai/chat/actions/types"
import { BulkChange } from "../../../catalog/bulk-edit/change"
import type { BulkDiff } from "../../../catalog/bulk-edit/plan"
import type { BulkProduct } from "../../../catalog/bulk-edit/products"
import { planContext } from "../../../catalog/bulk-edit/context"
import { resolveProducts } from "../targets"
import type { ProductTarget } from "../targets"
import { commonWarnings, countsOf, digestOf, planAll, replan, writePlanned } from "./product-bulk"
import type { Planned } from "./product-bulk"

/**
 * A product action that is one bulk edit change (stock, status, category,
 * tag, brand): the target resolved, every product planned as the bulk
 * edit plans it, the card made of the plans; at confirm planned again and
 * written only when nothing moved; undone by the inverse change on the
 * products written, each planned again (one changed since is left).
 */

type Words = Readonly<Record<AssistantLocale, string>>

export interface Written {
  id: string
  diff: BulkDiff
}

export interface BulkKindSpec<Params extends { target: ProductTarget }> {
  kind: ActionKind
  params: z.ZodType<Params>
  permission: readonly ["POST", string]
  /** The bulk change the parameters mean, with the card's fields; a refusal for the model. */
  changeOf(
    context: ActionContext,
    params: Params
  ): Promise<
    | { change: BulkChange; fields: ActionPreview["fields"]; warnings?: ActionPreview["warnings"] }
    | ProposalRefusal
  >
  table(planned: readonly Planned[], locale: AssistantLocale): NonNullable<ActionPreview["table"]>
  summary: Words
  done: Words
  undone: Words
  /** The changes that put the written products back; null for none. */
  inverse(change: BulkChange, written: readonly Written[]): { change: BulkChange; ids: string[] }[]
  /** An undo of its own (stock: each level back to its count). */
  undo?(
    context: ActionContext,
    payload: Record<string, unknown>,
    written: Written[]
  ): Promise<ActionOutcome>
}

const isRefusal = (value: object): value is ProposalRefusal => "error" in value

/**
 * Whether a product still holds what the action wrote in its one-valued
 * fields (brand, main category); a field the action did not write passes.
 */
export function stillAsWritten(product: BulkProduct, diff: BulkDiff): boolean {
  const now: Readonly<Record<string, unknown>> = {
    brand_id: product.brand?.id ?? null,
    primary_category_id: product.product_extension?.primary_category_id ?? null,
  }
  return Object.entries(diff).every(
    ([key, value]) => !Object.hasOwn(now, key) || (value.after ?? null) === now[key]
  )
}

const WrittenList = z.array(
  z.object({
    id: z.string(),
    diff: z.record(z.string(), z.object({ before: z.unknown(), after: z.unknown() })),
  })
)

export function bulkKind<Params extends { target: ProductTarget }>(
  spec: BulkKindSpec<Params>
): ActionKindDef<Params> {
  return {
    kind: spec.kind,
    params: spec.params,
    permission: spec.permission,
    undoable: true,
    async propose(context, params) {
      const made = await spec.changeOf(context, params)
      if (isRefusal(made)) {
        return { ok: false, ...made }
      }
      const found = await resolveProducts(
        context.container,
        params.target,
        MAX_ACTION_TARGETS,
        context.locale
      )
      if (!found.ok) {
        return found
      }
      const planned = await planAll(
        context,
        found.ids,
        made.change,
        await planContext(context.container, made.change, false)
      )
      const counts = countsOf(planned)
      if (counts.changed === 0) {
        return {
          ok: false,
          error: "nothing_changes",
          hint: "Every product is already so, or none can take it.",
        }
      }
      const blocked = planned.filter((each) => each.blocked).length
      return {
        ok: true,
        proposal: {
          payload: { product_ids: found.ids, change: made.change, digest: digestOf(planned) },
          preview: {
            summary: sentence(spec.summary, context.locale, { n: counts.changed }),
            fields: [
              ...made.fields,
              ...(found.scope.length === 0
                ? []
                : [
                    {
                      label: context.locale === "tr" ? "Kapsam" : "Scope",
                      value: found.scope.join(", "),
                    },
                  ]),
            ],
            table: spec.table(planned, context.locale),
            counts,
            warnings: [
              ...(found.wide ? [warning("all_products", context.locale)] : []),
              ...(made.warnings ?? []),
              ...commonWarnings(counts, context.locale, blocked),
            ],
            body: null,
            reversible: true,
            screen: "products",
            target: null,
          },
        },
      }
    },
    async execute(context, payload) {
      const change = BulkChange.parse(payload["change"])
      const ids = z.array(z.string()).parse(payload["product_ids"])
      const planned = await replan(context, ids, change, String(payload["digest"]))
      if (planned === null) {
        return STALE
      }
      const tally = await writePlanned(context, spec.kind, planned)
      return {
        changed: tally.changed,
        failed: tally.failed,
        text: sentence(spec.done, context.locale, { n: tally.changed }),
        undo: { written: tally.written },
      }
    },
    async undo(context, payload, undo) {
      const written = WrittenList.parse(undo["written"])
      if (spec.undo !== undefined) {
        return await spec.undo(context, payload, written)
      }
      const change = BulkChange.parse(payload["change"])
      const diffs = new Map(written.map((each) => [each.id, each.diff]))
      let changed = 0
      let failed = 0
      for (const group of spec.inverse(change, written)) {
        const planned = await planAll(
          context,
          group.ids,
          group.change,
          await planContext(context.container, group.change, true)
        )
        // A brand or main category someone set since stays theirs: only what we left goes back
        const kept = planned.filter((each) =>
          stillAsWritten(each.product, diffs.get(each.product.id) ?? {})
        )
        const tally = await writePlanned(context, `${spec.kind}.undo`, kept)
        changed += tally.changed
        failed +=
          tally.failed +
          (planned.length - kept.length) +
          kept.filter((each) => each.plan.kind !== "write" || each.blocked).length
      }
      return { changed, failed, text: sentence(spec.undone, context.locale, { n: changed }) }
    },
  }
}
