import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { formatLira } from "@/features/marketplaces/price-rule"

/** A product's economics on the channel, as the server worked it out (kuruş). */
export interface ProductEconomics {
  commission_rate: number | null
  net: number | null
  cost: number | null
  loss: boolean
}

const P = "marketplaces.products.net"

/**
 * The product row's "komisyon sonrası net" (entegrator-ozellikleri.md
 * §7.1): the price last sent less the commission the statement (or the
 * last order) charged, its lowest listing; red "zarar" where it is under
 * the variant's cost. Nothing known yet: a dash.
 */
export function NetCell({ economics }: { economics: ProductEconomics | null | undefined }) {
  const { t } = useTranslation()
  const net = economics?.net ?? null
  if (!economics || net === null || economics.commission_rate === null) {
    return <span className="text-sm text-muted-foreground">—</span>
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <span
        className="tabular-nums"
        title={t(`${P}.hint`, {
          rate: economics.commission_rate,
          cost: economics.cost === null ? t(`${P}.noCost`) : formatLira(economics.cost),
        })}
      >
        {formatLira(net)}
      </span>
      {economics.loss ? <StatusBadge tone="danger">{t(`${P}.loss`)}</StatusBadge> : null}
    </div>
  )
}
