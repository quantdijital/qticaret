import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { VatRatesCard } from "@/features/settings/components/vat-rates-card"

const E = "settings.einvoice"

/**
 * Settings > KDV oranları (adr/0007 Ek 2026-11-04): the rates the
 * products carry. Who issues the invoices (BirFatura, Paraşüt), when and
 * in which series, and the accountant's monthly package are extensions
 * since 2026-12-12; a line leads there, and old `?part=` links go there
 * (the route).
 */
export function EinvoicePage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
      <PageHeader title={t("settings.sections.einvoice")} description={t(`${E}.vatSubtitle`)} />
      <VatRatesCard />
      <p className="text-[13px] text-muted-foreground">
        {t(`${E}.programMoved`)}{" "}
        <Link
          to="/extensions"
          search={{ category: "invoicing" }}
          className="font-medium text-foreground underline"
        >
          {t(`${E}.programLink`)}
        </Link>
      </p>
    </div>
  )
}
