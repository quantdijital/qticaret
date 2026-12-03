import { z } from "@medusajs/framework/zod"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { STATUS_WORDS, columnOf, label, warning } from "../../../../lib/ai/chat/actions/texts"
import type { ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import type { Cell } from "../../../../lib/ai/chat/blocks"
import type { BulkChange } from "../../../catalog/bulk-edit/change"
import { MAX_TAG_LENGTH } from "../../../catalog/bulk-edit/change"
import { ProductTarget } from "../targets"
import { bulkKind } from "./bulk-kind"
import type { Written } from "./bulk-kind"
import { stateCells } from "./product-bulk"
import type { Planned } from "./product-bulk"
import { assignChange, assignInverse, assignText } from "./assign-change"
import { stockUndo } from "./stock-undo"

/**
 * The product actions that are one bulk edit change (adr/0093 Ek
 * 2026-12-04): stock at the default warehouse, publishing state, and a
 * category, tag or brand. Each goes through `bulkKind`.
 */

const productRow = (each: Planned, locale: AssistantLocale) => ({
  product: each.product.title,
  ...stateCells(each, locale),
})

const Stock = z
  .object({
    target: ProductTarget,
    mode: z
      .enum(["set", "adjust"])
      .describe("set: to this quantity; adjust: by it (negative takes away)."),
    value: z.number().int(),
  })
  .strict()
  .refine(({ mode, value }) =>
    mode === "set" ? value >= 0 && value <= 1_000_000 : value !== 0 && Math.abs(value) <= 100_000
  )

export const updateStockAction: ActionKindDef<z.infer<typeof Stock>> = bulkKind({
  kind: "products.update_stock",
  params: Stock,
  permission: ["POST", "/admin/inventory-items/location-levels/batch"],
  changeOf: (context, params) =>
    Promise.resolve({
      change: { action: "stock", mode: params.mode, value: params.value },
      fields: [
        {
          label: label("change", context.locale),
          value:
            params.mode === "set"
              ? `${context.locale === "tr" ? "Adet" : "Quantity"} = ${String(params.value)}`
              : `${params.value > 0 ? "+" : ""}${String(params.value)}`,
        },
        {
          label: label("location", context.locale),
          value: context.locale === "tr" ? "Varsayılan depo" : "Default location",
        },
      ],
    }),
  table: (planned, locale) => ({
    columns: [
      columnOf("product", "text", locale),
      columnOf("variant", "text", locale),
      columnOf("before", "number", locale),
      columnOf("after", "number", locale),
      columnOf("state", "text", locale),
      columnOf("note", "text", locale),
    ],
    rows: planned.flatMap((each): Record<string, Cell>[] => {
      if (each.plan.kind !== "write") {
        return [{ ...productRow(each, locale), variant: null, before: null, after: null }]
      }
      const variants = each.product.variants ?? []
      return Object.entries(each.plan.diff).map(([key, diff]) => {
        const item = key.split(":")[1] ?? ""
        const variant = variants.find((one) =>
          (one.inventory_items ?? []).some((each) => each.inventory_item_id === item)
        )
        return {
          ...productRow(each, locale),
          variant: (variant as { title?: string | null } | undefined)?.title ?? null,
          before: typeof diff.before === "number" ? diff.before : 0,
          after: typeof diff.after === "number" ? diff.after : null,
        }
      })
    }),
  }),
  summary: { tr: "{n} ürünün stoğu değişecek.", en: "Stock of {n} products will change." },
  done: { tr: "{n} ürünün stoğu güncellendi.", en: "Stock of {n} products was updated." },
  undone: { tr: "{n} ürünün stoğu eski haline döndü.", en: "Stock of {n} products was put back." },
  inverse: () => [],
  undo: stockUndo,
})

const Status = z.object({ target: ProductTarget, status: z.enum(["published", "draft"]) }).strict()

export const setStatusAction: ActionKindDef<z.infer<typeof Status>> = bulkKind({
  kind: "products.set_status",
  params: Status,
  permission: ["POST", "/admin/products/:id"],
  changeOf: (context, params) =>
    Promise.resolve({
      change: { action: "status", status: params.status },
      fields: [
        {
          label: label("new_status", context.locale),
          value: STATUS_WORDS[params.status][context.locale],
        },
      ],
    }),
  table: (planned, locale) => ({
    columns: [
      columnOf("product", "text", locale),
      columnOf("before", "text", locale),
      columnOf("after", "text", locale),
      columnOf("state", "text", locale),
      columnOf("note", "text", locale),
    ],
    rows: planned.map((each) => {
      const status =
        each.product.status === "published" || each.product.status === "draft"
          ? each.product.status
          : null
      const after =
        each.plan.kind === "write" && each.plan.write.action === "status"
          ? each.plan.write.status
          : null
      return {
        ...productRow(each, locale),
        before: status === null ? each.product.status : STATUS_WORDS[status][locale],
        after: after === null ? null : STATUS_WORDS[after][locale],
      }
    }),
  }),
  summary: {
    tr: "{n} ürünün yayın durumu değişecek.",
    en: "Publishing state of {n} products will change.",
  },
  done: { tr: "{n} ürünün yayın durumu değişti.", en: "Publishing state of {n} products changed." },
  undone: {
    tr: "{n} ürünün yayın durumu eski haline döndü.",
    en: "Publishing state of {n} products was put back.",
  },
  inverse: (change: BulkChange, written: readonly Written[]) =>
    change.action === "status"
      ? [
          {
            change: {
              action: "status",
              status: change.status === "published" ? "draft" : "published",
            },
            ids: written.map((each) => each.id),
          },
        ]
      : [],
})

const Assign = z
  .object({
    target: ProductTarget,
    operation: z
      .enum(["add", "remove", "set"])
      .describe("add / remove for a category or tag; set for a brand."),
    category: z.string().trim().min(1).max(100).optional().describe("The category's name."),
    tag: z.string().trim().min(1).max(MAX_TAG_LENGTH).optional().describe("The tag's name."),
    brand: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .nullable()
      .optional()
      .describe("The brand's name; null takes it off."),
  })
  .strict()
  .refine(
    (input) =>
      [input.category, input.tag, input.brand].filter((each) => each !== undefined).length === 1
  )

export const assignAction: ActionKindDef<z.infer<typeof Assign>> = bulkKind({
  kind: "products.assign",
  params: Assign,
  permission: ["POST", "/admin/products/:id"],
  changeOf: async (context, params) => {
    const made = await assignChange(context.container, params)
    if ("error" in made) {
      return made
    }
    return {
      change: made.change,
      fields: [
        {
          label: label("operation", context.locale),
          value: assignText(made.change, context.locale),
        },
        { label: label("target", context.locale), value: made.name },
      ],
      ...(made.newTag ? { warnings: [warning("new_tag", context.locale)] } : {}),
    }
  },
  // What changes is the card's fields (operation, target); ids are no words, so no before/after
  table: (planned, locale) => ({
    columns: [
      columnOf("product", "text", locale),
      columnOf("state", "text", locale),
      columnOf("note", "text", locale),
    ],
    rows: planned.map((each) => productRow(each, locale)),
  }),
  summary: { tr: "{n} ürün değişecek.", en: "{n} products will change." },
  done: { tr: "{n} ürün güncellendi.", en: "{n} products were updated." },
  undone: { tr: "{n} ürün eski haline döndü.", en: "{n} products were put back." },
  inverse: assignInverse,
})
