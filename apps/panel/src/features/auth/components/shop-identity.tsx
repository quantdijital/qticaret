import { useTranslation } from "react-i18next"
import type { AppShop } from "@/lib/app/shops"

/**
 * A shop as the app shows it before a password is typed: the name, then the
 * shop code and the panel's host in a fixed-width face, so a look-alike
 * shop or address stands out (adr/0094 Ek 2026-12-11 §5).
 */
export function ShopIdentity({ shop }: { shop: AppShop }) {
  const { t } = useTranslation()
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-medium">{shop.name}</span>
      <span className="truncate text-xs text-muted-foreground">
        {t("appEntry.shopCode")} <span className="font-mono">{shop.code}</span>
      </span>
      <span className="truncate font-mono text-xs text-muted-foreground">
        {new URL(shop.panel_url).host}
      </span>
    </span>
  )
}
