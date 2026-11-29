import { turkishDay } from "../../../lib/dashboard"
import type { SheetCell } from "../../../lib/sheets"
import type { FinanceReport } from "../../../api/admin/reports/finance/read"
import { OTHER_CURRENCIES_NOTE, amountOf, lira } from "./report-tables"

/** The finance report's tables as a file has them (F11.3). */

export const FINANCE_TABLES = ["vat", "payments", "chargebacks", "currencies"] as const
export type FinanceTable = (typeof FINANCE_TABLES)[number]

const METHODS: Record<string, string> = {
  paytr: "PayTR",
  iyzico: "iyzico",
  "bank-transfer": "Havale/EFT",
  cod: "Kapıda ödeme",
  "gift-card": "Hediye kartı",
  system: "Manuel ödeme",
}

const REASONS: Record<string, string> = {
  not_received: "Ürün ulaşmadı",
  unauthorized: "İzinsiz işlem",
  not_as_described: "Tanıma uymuyor",
  duplicate: "Mükerrer çekim",
  other: "Diğer",
}

const STATUSES: Record<string, string> = {
  open: "Açık",
  evidence_submitted: "Belge sunuldu",
  won: "Kazanıldı",
  lost: "Kaybedildi",
}

/**
 * The `/en` market's money, a block per currency, each table headed with
 * its currency (docs/24 D1-3): never a lira column, never summed with one.
 */
function otherCurrencyRows(report: FinanceReport): SheetCell[][] {
  const blocks = report.other_currencies.map((part) => {
    const code = part.currency_code.toUpperCase()
    return [
      [`${code}: ${String(part.orders)} sipariş`],
      [`KDV oranı (%)`, `Matrah (${code})`, `KDV (${code})`, `Toplam (${code})`],
      ...part.vat.map((row) => [
        row.rate,
        amountOf(row.base),
        amountOf(row.tax),
        amountOf(row.gross),
      ]),
      [
        "Ödeme yöntemi",
        "Ödeme",
        `Tahsil edilen (${code})`,
        `İade edilen (${code})`,
        `Net (${code})`,
      ],
      ...part.payments.map((row) => [
        METHODS[row.method] ?? row.method,
        row.payments,
        amountOf(row.captured),
        amountOf(row.refunded),
        amountOf(row.net),
      ]),
      ...(part.chargebacks.length > 0
        ? [
            ["Ters ibraz (sipariş)", "Durum", `Tutar (${code})`],
            ...part.chargebacks.map((row) => [
              row.order_display_id === null ? "" : `#${String(row.order_display_id)}`,
              STATUSES[row.status] ?? row.status,
              amountOf(row.amount),
            ]),
          ]
        : []),
      [],
    ]
  })
  return blocks.length > 0 ? [[OTHER_CURRENCIES_NOTE], [], ...blocks.flat()] : []
}

export function financeTables(report: FinanceReport): Record<FinanceTable, SheetCell[][]> {
  return {
    vat: [
      ["KDV oranı (%)", "Matrah (TL)", "KDV (TL)", "Toplam (TL)"],
      ...report.vat.map((row) => [row.rate, lira(row.base), lira(row.tax), lira(row.gross)]),
    ],
    payments: [
      ["Ödeme yöntemi", "Ödeme", "Tahsil edilen (TL)", "İade edilen (TL)", "Net (TL)"],
      ...report.payments.map((row) => [
        METHODS[row.method] ?? row.method,
        row.payments,
        lira(row.captured),
        lira(row.refunded),
        lira(row.net),
      ]),
    ],
    chargebacks: [
      ["Sipariş", "Sağlayıcı", "Sebep", "Durum", "Tutar (TL)", "Açılış", "Son gün"],
      ...report.chargebacks.map((row) => [
        row.order_display_id === null ? "" : `#${String(row.order_display_id)}`,
        row.provider,
        REASONS[row.reason] ?? row.reason,
        STATUSES[row.status] ?? row.status,
        lira(row.amount),
        turkishDay(new Date(row.opened_at)),
        row.due_at ? turkishDay(new Date(row.due_at)) : "",
      ]),
    ],
    currencies: otherCurrencyRows(report),
  }
}

export const FINANCE_SHEETS: Record<FinanceTable, { name: string; widths: number[] }> = {
  vat: { name: "KDV dökümü", widths: [14, 16, 14, 16] },
  payments: { name: "Tahsilat", widths: [20, 10, 18, 18, 14] },
  chargebacks: { name: "Ters ibrazlar", widths: [12, 14, 20, 16, 12, 12, 12] },
  currencies: { name: "Diğer para birimleri", widths: [22, 14, 18, 18, 14] },
}
