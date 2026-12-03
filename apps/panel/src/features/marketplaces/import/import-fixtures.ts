import type {
  ImportItem,
  ImportRun,
  ImportRunCounts,
} from "@/features/marketplaces/import/import-api"

/** Test stand-ins for the import's API (contract v1): a run and its items. */

export const countsOf = (changes: Partial<ImportRunCounts> = {}): ImportRunCounts => ({
  total: 3,
  variants: 5,
  create: 1,
  link: 1,
  skip: 0,
  conflict: 1,
  selected: 2,
  unresolved: 1,
  done: 0,
  failed: 0,
  skipped: 0,
  pending: 3,
  created_products: 0,
  linked_products: 0,
  image_failures: 0,
  ...changes,
})

export const runOf = (
  status: ImportRun["status"],
  changes: Partial<Omit<ImportRun, "counts">> & { counts?: Partial<ImportRunCounts> } = {}
): ImportRun => {
  const { counts, ...rest } = changes
  return {
    id: "mpimr_1",
    channel: "trendyol",
    status,
    options: null,
    counts: countsOf(counts),
    scanned_pages: 2,
    started_at: "2026-12-03T09:00:00Z",
    scanned_at: null,
    import_started_at: null,
    finished_at: null,
    cancel_requested: false,
    last_error: null,
    created_at: "2026-12-03T09:00:00Z",
    ...rest,
  }
}

export const itemOf = (id: string, changes: Partial<ImportItem> = {}): ImportItem => ({
  id,
  run_id: "mpimr_1",
  remote_key: `KEY-${id}`,
  title: `Ürün ${id}`,
  brand: "Atölye",
  category_path: "Ev > Mutfak > Bıçak",
  image_url: null,
  image_count: 2,
  remote_state: "on_sale",
  variant_count: 1,
  variants: [
    {
      barcode: `869${id}`,
      stock_code: `SK-${id}`,
      options: { Boy: "20 cm" },
      quantity: 4,
      sale_price: 50_000,
      list_price: 60_000,
      vat_rate: 20,
      match: null,
      already_linked: false,
    },
  ],
  decision: "create",
  reason_code: "no_match",
  action: "create",
  target_product_id: null,
  status: "pending",
  product_id: null,
  error_code: null,
  warnings: [],
  attempts: 0,
  updated_at: "2026-12-03T09:00:00Z",
  ...changes,
})

/** A conflict whose variants fall on two of our products. */
export const crossItem = () =>
  itemOf("c1", {
    title: "Şef bıçağı seti",
    decision: "conflict",
    reason_code: "cross_product",
    action: null,
    variant_count: 2,
    variants: [
      {
        barcode: "8690001",
        stock_code: "SEF-20",
        options: { Boy: "20 cm" },
        quantity: 3,
        sale_price: 120_000,
        list_price: null,
        vat_rate: 20,
        match: { variant_id: "variant_1", product_id: "prod_1", by: "barcode" },
        already_linked: false,
      },
      {
        barcode: "8690002",
        stock_code: "SEF-25",
        options: { Boy: "25 cm" },
        quantity: 1,
        sale_price: 140_000,
        list_price: null,
        vat_rate: 20,
        match: { variant_id: "variant_9", product_id: "prod_2", by: "sku" },
        already_linked: false,
      },
    ],
  })

/** A JSON answer as `fetch` gives it. */
export const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

/** A POST's body as it was sent. */
export const sentBody = (call: unknown[]): unknown => {
  const init = call[1] as { body?: string } | undefined
  return init?.body ? JSON.parse(init.body) : undefined
}
