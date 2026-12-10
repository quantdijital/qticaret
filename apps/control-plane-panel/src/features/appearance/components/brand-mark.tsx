import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { logoFor, useShownAppearance } from "@/features/appearance/shown"

/**
 * The platform's mark on the menu's ground (the menu, the sign-in pages):
 * the owner's logo, else the name's first letter and the name; "Üst panel"
 * under it always, whatever the colours, so it is never taken for a shop's
 * panel. Folded to icons, the letter square alone (the logo's text would
 * not fit).
 */
export function BrandMark({ size = "md" }: { size?: "md" | "lg" }) {
  const { t } = useTranslation()
  const look = useShownAppearance()
  const logo = logoFor(look)
  const product = t("app.product")
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center bg-sidebar-primary font-semibold text-sidebar-primary-foreground",
          size === "lg" ? "size-9 rounded-lg text-base" : "size-8 rounded-md text-sm",
          logo ? "hidden group-data-[collapsible=icon]:flex" : null
        )}
      >
        {product.slice(0, 1)}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
        {logo ? (
          <img
            src={logo}
            alt={product}
            className={cn(
              "w-auto max-w-44 object-contain object-left",
              size === "lg" ? "h-8" : "h-7"
            )}
          />
        ) : (
          <span
            className={cn(
              "truncate font-semibold",
              size === "lg" ? "text-sm lg:text-base" : "text-sm"
            )}
          >
            {product}
          </span>
        )}
        <span className="truncate text-xs text-sidebar-muted-foreground">{t("app.name")}</span>
      </div>
    </div>
  )
}
