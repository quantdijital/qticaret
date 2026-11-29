import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { formatCount, formatMoney } from "@qticaret/admin-ui/lib/format"
import type { OtherCurrencyRow } from "./other-currency-rows"

const O = "reports.otherCurrencies"

/**
 * The period's orders in other currencies (the `/en` market, docs/24 D1-3),
 * each in its own currency: never converted, never added to the lira
 * figures above. Nothing is drawn when every order was in lira.
 */
export function OtherCurrencies({
  rows,
  className,
}: {
  rows: readonly OtherCurrencyRow[] | undefined
  className?: string
}) {
  const { t } = useTranslation()
  if (!rows || rows.length === 0) {
    return null
  }
  const finance = rows.some((row) => row.tax !== undefined || row.net !== undefined)
  return (
    <SectionCard
      title={t(`${O}.title`)}
      description={t(`${O}.hint`)}
      flush
      {...(className ? { className } : {})}
    >
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-5">{t(`${O}.currency`)}</TableHead>
            <TableHead className="text-right">{t(`${O}.orders`)}</TableHead>
            <TableHead className={finance ? "text-right" : "pr-5 text-right"}>
              {t(`${O}.sales`)}
            </TableHead>
            {finance ? (
              <>
                <TableHead className="hidden text-right sm:table-cell">{t(`${O}.tax`)}</TableHead>
                <TableHead className="pr-5 text-right">{t(`${O}.net`)}</TableHead>
              </>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const money = (amount: string | undefined) =>
              amount === undefined ? "—" : formatMoney(amount, row.currency_code)
            return (
              <TableRow key={row.currency_code}>
                <TableCell className="pl-5 font-medium">
                  {row.currency_code.toUpperCase()}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(row.orders)}</TableCell>
                <TableCell
                  className={
                    finance ? "text-right tabular-nums" : "pr-5 text-right font-medium tabular-nums"
                  }
                >
                  {money(row.sales)}
                </TableCell>
                {finance ? (
                  <>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {money(row.tax)}
                    </TableCell>
                    <TableCell className="pr-5 text-right font-medium tabular-nums">
                      {money(row.net)}
                    </TableCell>
                  </>
                ) : null}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </SectionCard>
  )
}
