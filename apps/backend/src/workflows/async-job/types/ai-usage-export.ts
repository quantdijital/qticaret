import { randomUUID } from "node:crypto"
import { z } from "@medusajs/framework/zod"
import { AI_USAGE_REPORT_FIELDS, checkUsageRange } from "../../../api/admin/ai/validators"
import { aiTaskNameTr } from "../../../lib/ai/task-names"
import { CSV_BOM, toCsv } from "../../../lib/security"
import { XLSX_MIME, writeXlsx } from "../../../lib/sheets"
import type { SheetCell } from "../../../lib/sheets"
import { aiUsageReport } from "../../ai/usage-report"
import type { AiUsageReport, AiUsageRequester } from "../../ai/usage-report"
import type { JobType } from "./types"

export const AI_USAGE_TABLES = ["tasks", "staff", "days"] as const
type AiUsageTable = (typeof AI_USAGE_TABLES)[number]

const input = z
  .object({
    ...AI_USAGE_REPORT_FIELDS,
    format: z.enum(["xlsx", "csv"]).default("xlsx"),
    table: z.enum(AI_USAGE_TABLES).optional(),
  })
  .strict()
  .superRefine(checkUsageRange)

const SHEETS: Record<AiUsageTable, { name: string; slug: string; widths: number[] }> = {
  tasks: { name: "İşe göre", slug: "is", widths: [32, 12, 12, 12, 12, 16, 16] },
  staff: { name: "Çalışana göre", slug: "calisan", widths: [32, 12, 12] },
  days: { name: "Günlük", slug: "gunluk", widths: [14, 12, 12] },
}

const requesterName = (line: AiUsageRequester): string =>
  line.kind === "storefront"
    ? "Vitrin araması"
    : line.kind === "system"
      ? "Sistem / toplu iş"
      : (line.name ?? "Ayrılmış çalışan")

/** The report's tables as the file has them: calls and credits, the own key's tokens; never a cost. */
export function aiUsageTables(report: AiUsageReport): Record<AiUsageTable, SheetCell[][]> {
  return {
    tasks: [
      ["İş", "Kullanım", "Başarılı", "Reddedilen", "Hatalı", "Kredi", "Token (kendi anahtar)"],
      ...report.tasks.map((line) => [
        aiTaskNameTr(line.id),
        line.calls,
        line.succeeded,
        line.refused,
        line.failed,
        line.credits,
        line.input_tokens + line.output_tokens,
      ]),
    ],
    staff: [
      ["Kim", "Kullanım", "Kredi"],
      ...report.requesters.map((line) => [requesterName(line), line.calls, line.credits]),
    ],
    days: [
      ["Gün", "Kullanım", "Kredi"],
      ...report.days.map((line) => [line.day, line.calls, line.credits]),
    ],
  }
}

/**
 * The AI usage report as a file ("Yapay zekâ kullanımı"): the screen's
 * numbers over the same days; an xlsx with a sheet per table or one table
 * as CSV (`;`, BOM). Owner and admin only (`managersOnly`, and not a read
 * job other roles may start); staff names in it make its download a
 * personal data read. Text cells are escaped against formulas.
 */
export const aiUsageExport: JobType<z.infer<typeof input>> = {
  input,
  singleton: false,
  resultTtlDays: 7,
  containsPersonalData: true,
  managersOnly: true,
  execute: async ({ container, progress, resultFile }, query) => {
    const report = await aiUsageReport(container, query)
    await progress(30)
    const tables = aiUsageTables(report)
    const table = query.table ?? "tasks"
    const name =
      query.format === "csv" ? `yapay-zeka-kullanimi-${SHEETS[table].slug}` : "yapay-zeka-kullanimi"
    const file = await resultFile(
      `${name}-${report.from}_${report.to}-${randomUUID().slice(0, 8)}.${query.format}`,
      query.format === "xlsx" ? XLSX_MIME : "text/csv"
    )
    if (query.format === "xlsx") {
      const sheets = AI_USAGE_TABLES.map((key) => ({
        name: SHEETS[key].name,
        widths: SHEETS[key].widths,
        rows: tables[key],
      }))
      for await (const chunk of writeXlsx(sheets)) {
        await file.write(chunk as Buffer)
      }
    } else {
      await file.write(CSV_BOM)
      await file.write(toCsv(tables[table], ";", { decimalComma: true }))
    }
    await progress(100)
    return {
      summary: {
        format: query.format,
        from: report.from,
        to: report.to,
        calls: report.totals.calls,
      },
    }
  },
}
