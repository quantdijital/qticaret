import { Link } from "@tanstack/react-router"
import { Plus, Upload } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { PLAN_STRIP_ID } from "@/components/layout/plan-status-banner"
import { usePlanRestricted } from "@/features/auth/api/staff"
import { SheetExportMenu } from "@/features/products/components/sheet-export-menu"
import { useLimitStanding } from "@/features/settings/api/plan"
import { isFull } from "@/features/settings/plan-rules"

/**
 * The product list's header buttons: the sheet's export and import, and
 * "Ürün ekle", disabled at the package's limit or while the shop is
 * restricted (the notice it points to says why).
 */
export function ProductsHeaderActions({
  limitNoticeId,
  onImport,
}: {
  /** The product limit's notice, which the disabled add button points to. */
  limitNoticeId: string
  onImport: () => void
}) {
  const { t } = useTranslation()
  const productsFull = isFull(useLimitStanding("products"))
  const restricted = usePlanRestricted()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SheetExportMenu />
      <Button variant="outline" onClick={onImport}>
        <Upload />
        <span className="max-md:sr-only">{t("products.sheets.import")}</span>
      </Button>
      {productsFull || restricted ? (
        // At the package's limit the notice below says why (adr/0061 Ek C14); while the
        // shop is restricted or suspended, the strip above every page (Ek C15)
        <Button
          disabled
          title={t(restricted ? "plan.strip.closed" : "plan.createBlocked")}
          aria-describedby={restricted ? PLAN_STRIP_ID : limitNoticeId}
        >
          <Plus />
          {t("products.add")}
        </Button>
      ) : (
        <Button asChild>
          <Link to="/products/new">
            <Plus />
            {t("products.add")}
          </Link>
        </Button>
      )}
    </div>
  )
}
