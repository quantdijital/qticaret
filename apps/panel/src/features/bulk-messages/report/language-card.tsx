import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import type { BulkReport, LanguageCounts } from "@/features/bulk-messages/api/types"
import { formatCount } from "@qticaret/admin-ui/lib/format"

const R = "bulkMessages.report"

const COLUMNS = [
  "targeted",
  "sent",
  "pending",
  "failed",
  "skipped",
] as const satisfies readonly (keyof LanguageCounts)[]

/**
 * The campaign by its recipients' language (docs/27 M3): how many it was
 * fixed to reach in each and what became of them; a skipped English
 * recipient is often one the campaign has no English for. Only for an
 * e-mail that reached more than Turkish.
 */
export function LanguageCard({ report }: { report: BulkReport }) {
  const { t } = useTranslation()
  const locales = report.locales ?? []
  if (report.channel !== "email" || !locales.some((row) => row.locale !== "tr")) {
    return null
  }
  return (
    <SectionCard title={t(`${R}.languagesTitle`)} description={t(`${R}.languagesHint`)}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t(`${R}.language`)}
              </th>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-3 py-2 text-right font-medium">
                  {t(`${R}.counts.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {locales.map((row) => (
              <tr key={row.locale} className="border-b last:border-b-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  {t(`${R}.languages.${row.locale}`, { defaultValue: row.locale.toUpperCase() })}
                </th>
                {COLUMNS.map((column) => (
                  <td key={column} className="px-3 py-2 text-right tabular-nums">
                    {formatCount(row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}
