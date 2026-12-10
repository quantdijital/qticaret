import type {
  ImportItem,
  ImportOptions,
  ImportRun,
  PriceRule,
  StartBody,
} from "@/features/marketplaces/import/import-api"
import { PERCENT_MAX, PERCENT_MIN } from "@/features/marketplaces/import/import-api"

/**
 * What the import screens decide from a run, kept apart from them: the
 * step it stands on, the options' check and their example line, and the
 * words for the server's codes.
 */

export type ImportStep = "scan" | "review" | "import"

/** Where a run stands: none or one stopped before its import starts again at Tara. */
export function stepOf(run: ImportRun | null | undefined): ImportStep {
  if (!run) {
    return "scan"
  }
  switch (run.status) {
    case "queued":
    case "scanning":
      return "scan"
    case "ready":
      return "review"
    case "importing":
    case "done":
      return "import"
    case "failed":
    case "cancelled":
      // A run stopped before anything was imported is a scan to start again
      return run.import_started_at ? "import" : "scan"
  }
}

export const DEFAULT_OPTIONS: ImportOptions = {
  publish: false,
  import_stock: true,
  price_rule: "same",
  percent: null,
  keep_marketplace_prices: true,
}

export interface OptionsForm {
  publish: boolean
  importStock: boolean
  /** A linked listing keeps its marketplace price (contract change 1). */
  keepPrices: boolean
  priceRule: PriceRule
  /** As typed ("-10"); read only with the percent rule. */
  percent: string
}

export const formOf = (options: ImportOptions | null | undefined): OptionsForm => {
  const from = options ?? DEFAULT_OPTIONS
  return {
    publish: from.publish,
    importStock: from.import_stock,
    keepPrices: from.keep_marketplace_prices ?? true,
    priceRule: from.price_rule,
    percent: from.percent === null ? "" : String(from.percent).replace(".", ","),
  }
}

/** The percent as a number ("-10", "12,5"); null when it is not one. */
export function readPercent(text: string): number | null {
  const clean = text.trim().replace(/\s/g, "").replace(",", ".").replace(/^−/, "-")
  if (!/^[+-]?\d{1,3}(?:\.\d{1,2})?$/.test(clean)) {
    return null
  }
  return Number(clean)
}

export type PercentProblem = "required" | "range" | null

export function percentProblem(form: OptionsForm): PercentProblem {
  if (form.priceRule !== "percent") {
    return null
  }
  if (form.percent.trim() === "") {
    return "required"
  }
  const value = readPercent(form.percent)
  return value === null || value < PERCENT_MIN || value > PERCENT_MAX ? "range" : null
}

/** The start's body; null while the percent does not read. */
export function startBodyOf(form: OptionsForm): StartBody | null {
  if (percentProblem(form)) {
    return null
  }
  const base = {
    publish: form.publish,
    import_stock: form.importStock,
    keep_marketplace_prices: form.keepPrices,
    price_rule: form.priceRule,
  }
  if (form.priceRule !== "percent") {
    return base
  }
  const percent = readPercent(form.percent)
  return percent === null ? null : { ...base, percent }
}

/** The example price the options line shows (kuruş): display only, the server works out the real one. */
export const EXAMPLE_PRICE = 50_000

/** Our price for a marketplace price under the rule, to the kuruş; null where none is written. */
export function examplePrice(form: OptionsForm, kurus = EXAMPLE_PRICE): number | null {
  if (form.priceRule === "none") {
    return null
  }
  if (form.priceRule === "same") {
    return kurus
  }
  const percent = readPercent(form.percent)
  if (percent === null || percent < PERCENT_MIN || percent > PERCENT_MAX) {
    return null
  }
  return Math.round(kurus * (1 + percent / 100))
}

/** A server key (`marketplaces.import_scan_failed`) as the panel's key under `marketplaces.import.serverErrors`. */
export const serverErrorKey = (key: string | null): string =>
  `marketplaces.import.serverErrors.${(key ?? "unknown").replace(/^marketplaces\./, "").replace(/[^a-z_]/g, "")}`

/** The products an item touches on our side: those its variants matched. */
export function matchedProducts(item: Pick<ImportItem, "variants">): string[] {
  return [
    ...new Set(
      item.variants.flatMap((variant) => (variant.match ? [variant.match.product_id] : []))
    ),
  ]
}

/** What "Aktar" asks of an item: link where the scan found it, a new product otherwise; none for a linked one. */
export function importActionOf(item: ImportItem): "create" | "link" | null {
  if (item.status === "done" || item.reason_code === "already_linked") {
    return null
  }
  return item.decision === "link" ? "link" : "create"
}

/** A failed item's error as a key under `marketplaces.import.itemErrors`. */
export const itemErrorKey = (code: string | null) =>
  `marketplaces.import.itemErrors.${code && /^[a-z_]{1,40}$/.test(code) ? code : "unknown"}`

/** A reason code as its key under `marketplaces.import.reasons`. */
export const reasonKey = (code: string) =>
  `marketplaces.import.reasons.${/^[a-z_]{1,40}$/.test(code) ? code : "unknown"}`

/**
 * Why an import item is on the Sorunlar tab, as a key: a failed one by its
 * error, an undecided one by its reason (report.ts puts the code in
 * `remote_code`); null for any other issue.
 */
export function importIssueReasonKey(issue: {
  subject_type: string
  code: string
  remote_code: string | null
}): string | null {
  if (issue.subject_type !== "import" || !issue.remote_code) {
    return null
  }
  if (issue.code === "import_failed" && issue.remote_code !== "import_stalled") {
    return itemErrorKey(issue.remote_code)
  }
  return issue.code === "import_conflict" ? reasonKey(issue.remote_code) : null
}
