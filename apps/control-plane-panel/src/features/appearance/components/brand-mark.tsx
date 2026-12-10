import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { logoFor, useShownAppearance } from "@/features/appearance/shown"

/**
 * The platform's mark on the menu's ground (the menu, the sign-in pages):
 * the owner's logo, else the name's first letter and the name; "Üst panel"
 * under it always, whatever the colours, so it is never taken for a shop's
 * panel. Folded to icons, the tab icon alone in the same square (the
 * logo's text would not fit; owner 2026-12-11), else the letter square.
 */
export function BrandMark({
  size = "md",
  folds = false,
}: {
  size?: "md" | "lg"
  /** In the menu, which folds to icons; the sign-in pages and the preview never fold */
  folds?: boolean
}) {
  const { t } = useTranslation()
  const look = useShownAppearance()
  const logo = logoFor(look)
  const icon = folds ? look.favicon_url : null
  const product = t("app.product")
  const square = size === "lg" ? "size-9 rounded-lg" : "size-8 rounded-md"
  return (
    <div className="flex min-w-0 items-center gap-3">
      {/* The letter: beside the name when there is no logo, folded when there is no icon */}
      <span
        aria-hidden="true"
        data-brand="letter"
        className={cn(
          "flex shrink-0 items-center justify-center bg-sidebar-primary font-semibold text-sidebar-primary-foreground",
          square,
          size === "lg" ? "text-base" : "text-sm",
          logo && icon ? "hidden" : null,
          logo && !icon ? "hidden group-data-[collapsible=icon]:flex" : null,
          !logo && icon ? "group-data-[collapsible=icon]:hidden" : null
        )}
      >
        {product.slice(0, 1)}
      </span>
      {icon ? (
        <img
          src={icon}
          alt={product}
          data-brand="icon"
          className={cn(
            "hidden max-w-none shrink-0 object-contain group-data-[collapsible=icon]:block",
            square
          )}
        />
      ) : null}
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
