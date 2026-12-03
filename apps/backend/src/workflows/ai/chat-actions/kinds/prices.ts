import { createHash } from "node:crypto"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { serverErrorMessage } from "../../../../lib/errors/messages"
import {
  columnOf,
  label,
  numberText,
  sentence,
  stateWord,
  warning,
} from "../../../../lib/ai/chat/actions/texts"
import { MAX_ACTION_TARGETS, STALE } from "../../../../lib/ai/chat/actions/types"
import type {
  ActionContext,
  ActionKindDef,
  ActionPreview,
} from "../../../../lib/ai/chat/actions/types"
import type { ShopVatRates } from "../../../../lib/marketplaces/listing-settings"
import { PRICE_FIELDS } from "../../../catalog/prices"
import { shopVatRates } from "../../../marketplace/listings-vat"
import { ProductTarget, resolveProducts } from "../targets"
import { writeOne } from "./product-bulk"
import type { WriteTally } from "./product-bulk"
import { PriceRule, ROUNDINGS, priceLines, priceWrite, undoPriceWrite } from "./prices-plan"
import type { PriceLine, PriceProduct, Rounding } from "./prices-plan"

/**
 * `products.update_prices`: the base TRY price of the named products'
 * variants by a rule the server works out (adr/0093 Ek 2026-12-04),
 * written through the bulk edit's own writer (Medusa's variant update).
 */

const Params = z
  .object({
    target: ProductTarget,
    change: PriceRule,
    rounding: z
      .enum(ROUNDINGS)
      .optional()
      .describe("none (default); whole: to the lira; 90 / 99: ending ,90 or ,99."),
  })
  .strict()
type Params = z.infer<typeof Params>

const FIELDS = [
  "id",
  "title",
  "type_id",
  "variants.id",
  "variants.title",
  ...PRICE_FIELDS,
  "variants.variant_extension.cost",
]

async function readProducts(
  context: ActionContext,
  ids: readonly string[]
): Promise<PriceProduct[]> {
  const { data } = await context.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: FIELDS,
    filters: { id: [...ids] },
  })
  const byId = new Map((data as unknown as PriceProduct[]).map((row) => [row.id, row]))
  return ids.flatMap((id) => {
    const product = byId.get(id)
    return product === undefined ? [] : [product]
  })
}

const digestOf = (lines: readonly PriceLine[]): string =>
  createHash("sha256")
    .update(
      JSON.stringify(lines.map((line) => [line.variant_id, line.before, line.after, line.state]))
    )
    .digest("hex")

function changeText(rule: PriceRule, locale: ActionContext["locale"]): string {
  const value = numberText(Math.abs(rule.value), locale)
  if (rule.mode === "set") {
    return locale === "tr" ? `Fiyat ${value} TL olarak ayarlanır` : `Price set to ${value} TRY`
  }
  if (rule.mode === "percent") {
    const up = rule.value > 0
    return locale === "tr"
      ? `%${value} ${up ? "artış" : "indirim"}`
      : `${value}% ${up ? "up" : "down"}`
  }
  const up = rule.value > 0
  return locale === "tr"
    ? `${value} TL ${up ? "artış" : "azalış"}`
    : `${value} TRY ${up ? "up" : "down"}`
}

const ROUNDING_WORDS: Record<Rounding, { tr: string; en: string }> = {
  none: { tr: "Yok", en: "None" },
  whole: { tr: "Tam liraya", en: "To the lira" },
  "90": { tr: ",90 ile biter", en: "Ends in .90" },
  "99": { tr: ",99 ile biter", en: "Ends in .99" },
}

function previewOf(
  context: ActionContext,
  params: Params,
  lines: PriceLine[],
  scope: string[],
  products: number,
  wide = false
): ActionPreview {
  const { locale } = context
  const changed = lines.filter((line) => line.state === "change")
  const changedProducts = new Set(changed.map((line) => line.product_id)).size
  const belowCost = changed.filter((line) => line.below_cost).length
  const large =
    params.change.mode === "percent"
      ? Math.abs(params.change.value) > 50
      : changed.some((line) => line.change !== null && Math.abs(line.change) > 50)
  const skipped = lines.filter((line) => line.state === "skipped").length
  const unchanged = lines.filter((line) => line.state === "unchanged").length
  return {
    summary: sentence(
      {
        tr: "{p} ürünün {v} varyantının fiyatı değişecek.",
        en: "The price of {v} variants of {p} products will change.",
      },
      locale,
      { p: changedProducts, v: changed.length }
    ),
    fields: [
      { label: label("change", locale), value: changeText(params.change, locale) },
      {
        label: label("rounding", locale),
        value: ROUNDING_WORDS[params.rounding ?? "none"][locale],
      },
      ...(scope.length === 0 ? [] : [{ label: label("scope", locale), value: scope.join(", ") }]),
    ],
    table: {
      columns: [
        columnOf("product", "text", locale),
        columnOf("variant", "text", locale),
        columnOf("before", "money", locale),
        columnOf("after", "money", locale),
        columnOf("change", "percent", locale),
        columnOf("state", "text", locale),
        columnOf("note", "text", locale),
      ],
      rows: lines.map((line) => ({
        product: line.product,
        variant: line.variant,
        before: line.before,
        after: line.after,
        change: line.change,
        state: stateWord(line.state, locale),
        note: line.note === null ? null : serverErrorMessage(line.note, locale),
      })),
      currency: "TRY",
    },
    counts: { targets: products, changed: changedProducts, unchanged, skipped },
    warnings: [
      ...(wide ? [warning("all_products", locale)] : []),
      ...(belowCost > 0 ? [warning("below_cost", locale, belowCost)] : []),
      ...(large ? [warning("large_change", locale)] : []),
      ...(skipped > 0 ? [warning("skipped_some", locale, skipped)] : []),
    ],
    body: null,
    reversible: true,
    screen: "products",
    target: null,
  }
}

/** The card's lines; each product's KDV rate (its type's, else the default) for the cost check. */
const linesOf = (products: readonly PriceProduct[], params: Params, vat: ShopVatRates) =>
  products.flatMap((product) =>
    priceLines(
      product,
      params.change,
      params.rounding ?? "none",
      (product.type_id ? vat.byType.get(product.type_id) : undefined) ?? vat.fallback
    )
  )

export const updatePricesAction: ActionKindDef<Params> = {
  kind: "products.update_prices",
  params: Params,
  permission: ["POST", "/admin/products/:id"],
  undoable: true,
  async propose(context, params) {
    const found = await resolveProducts(
      context.container,
      params.target,
      MAX_ACTION_TARGETS,
      context.locale
    )
    if (!found.ok) {
      return found
    }
    const products = await readProducts(context, found.ids)
    const lines = linesOf(products, params, await shopVatRates(context.container))
    if (!lines.some((line) => line.state === "change")) {
      return {
        ok: false,
        error: "nothing_changes",
        hint: "Every price is already so, or none can take it.",
      }
    }
    return {
      ok: true,
      proposal: {
        payload: {
          product_ids: products.map((product) => product.id),
          change: params.change,
          rounding: params.rounding ?? "none",
          digest: digestOf(lines),
        },
        preview: previewOf(context, params, lines, found.scope, products.length, found.wide),
      },
    }
  },
  async execute(context, payload) {
    const params = {
      change: PriceRule.parse(payload["change"]),
      rounding: z.enum(ROUNDINGS).parse(payload["rounding"]),
    }
    const ids = z.array(z.string()).parse(payload["product_ids"])
    const products = await readProducts(context, ids)
    const lines = products.flatMap((product) => priceLines(product, params.change, params.rounding))
    if (products.length !== ids.length || digestOf(lines) !== payload["digest"]) {
      return STALE
    }
    const tally: WriteTally = { changed: 0, failed: 0, written: [] }
    const undo: {
      product_id: string
      variant_id: string
      before: number | null
      after: number | null
    }[] = []
    for (const product of products) {
      const own = lines.filter((line) => line.product_id === product.id)
      const variants = priceWrite(product, own)
      if (variants.length === 0) {
        continue
      }
      const diff = Object.fromEntries(
        own
          .filter((line) => line.state === "change")
          .map((line) => [
            `variant:${line.variant_id}:price:try`,
            { before: line.before, after: line.after },
          ])
      )
      const before = tally.changed
      await writeOne(
        context,
        "products.update_prices",
        product.id,
        { action: "price", variants },
        diff,
        tally
      )
      if (tally.changed > before) {
        undo.push(
          ...own
            .filter((line) => line.state === "change")
            .map((line) => ({
              product_id: product.id,
              variant_id: line.variant_id,
              before: line.before,
              after: line.after,
            }))
        )
        // Kept on the row after each product: a run cut short stays undoable for what it wrote
        await context.progress?.({ lines: undo })
      }
    }
    return {
      changed: tally.changed,
      failed: tally.failed,
      text: sentence(
        { tr: "{n} ürünün fiyatı güncellendi.", en: "Prices of {n} products were updated." },
        context.locale,
        { n: tally.changed }
      ),
      undo: { lines: undo },
    }
  },
  async undo(context, _payload, undo) {
    const lines = z
      .array(
        z.object({
          product_id: z.string(),
          variant_id: z.string(),
          before: z.number().nullable(),
          after: z.number().nullable(),
        })
      )
      .parse(undo["lines"])
    const ids = [...new Set(lines.map((line) => line.product_id))]
    const products = await readProducts(context, ids)
    const tally: WriteTally = { changed: 0, failed: 0, written: [] }
    let moved = 0
    for (const product of products) {
      const own = lines.filter((line) => line.product_id === product.id)
      const back = undoPriceWrite(product, own)
      moved += back.moved
      if (back.variants.length > 0) {
        const diff = Object.fromEntries(
          own.map((line) => [
            `variant:${line.variant_id}:price:try`,
            { before: line.after, after: line.before },
          ])
        )
        await writeOne(
          context,
          "products.update_prices.undo",
          product.id,
          { action: "price", variants: back.variants },
          diff,
          tally
        )
      }
    }
    return {
      changed: tally.changed,
      failed: tally.failed + moved,
      text: sentence(
        { tr: "{n} ürünün fiyatı eski haline döndü.", en: "Prices of {n} products were put back." },
        context.locale,
        { n: tally.changed }
      ),
    }
  },
}
