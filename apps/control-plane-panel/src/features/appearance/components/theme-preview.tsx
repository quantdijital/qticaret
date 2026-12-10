import { LayoutDashboard, LifeBuoy, Package, Store } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { BrandMark } from "./brand-mark"

const MENU = [
  { key: "dashboard", icon: LayoutDashboard },
  { key: "shops", icon: Store },
  { key: "support", icon: LifeBuoy },
  { key: "packages", icon: Package },
] as const

/**
 * The panel in miniature (the shop panel's preview, mirrored): the menu
 * with the mark and "Üst panel", then buttons and a field as the choices
 * paint them. The whole page is painted too; this shows the menu at once
 * when it is folded.
 */
export function ThemePreview() {
  const { t } = useTranslation()
  return (
    <div
      className="flex flex-1 overflow-hidden rounded-lg border bg-background"
      // A picture of the panel: the card's title names it, its controls do nothing
      aria-hidden="true"
    >
      <div className="hidden w-52 shrink-0 flex-col gap-1 bg-sidebar p-3 text-sidebar-foreground sm:flex">
        <div className="mb-2 px-1">
          <BrandMark />
        </div>
        {MENU.map(({ key, icon: Icon }, index) => (
          <span
            key={key}
            className={cn(
              "flex h-8 items-center gap-2 rounded-md px-2 text-[13px]",
              index === 1
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-sidebar-muted-foreground"
            )}
          >
            <Icon className={cn("size-4", index === 1 ? "text-sidebar-primary" : null)} />
            {t(`nav.${key}`)}
          </span>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-base font-semibold">{t("appearance.previewTitle")}</span>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" tabIndex={-1}>
              {t("common.cancel")}
            </Button>
            <Button type="button" size="sm" tabIndex={-1}>
              {t("common.save")}
            </Button>
          </div>
        </div>
        <Input
          readOnly
          tabIndex={-1}
          placeholder={t("appearance.previewField")}
          value={t("appearance.previewValue")}
          aria-label={t("appearance.previewField")}
          className="max-w-sm"
        />
        <div className="flex flex-col gap-2 rounded-md border bg-card p-4">
          <span className="text-sm font-medium">{t("appearance.previewValue")}</span>
          <span className="text-xs text-muted-foreground">{t("app.name")}</span>
          <span className="text-sm text-primary underline-offset-4">{t("nav.support")}</span>
        </div>
      </div>
    </div>
  )
}
