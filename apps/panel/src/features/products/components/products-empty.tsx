import { Link } from "@tanstack/react-router"
import { PackageOpen, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { SampleOffer } from "@/features/sample-catalog/sample-offer"

/**
 * Ürünler with nothing in it: "no match" for a search or filter; else the
 * way to add the first product, and the sample catalogue's offer.
 */
export function ProductsEmpty({ filtered }: { filtered: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <PackageOpen className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">
        {filtered ? t("products.noMatch") : t("products.empty")}
      </p>
      {filtered ? null : (
        <Button asChild size="sm">
          <Link to="/products/new">
            <Plus />
            {t("products.add")}
          </Link>
        </Button>
      )}
      {filtered ? null : <SampleOffer />}
    </div>
  )
}
