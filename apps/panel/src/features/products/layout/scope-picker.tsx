import { useTranslation } from "react-i18next"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"

const L = "products.layout.scope"

/** Whom a saved layout is for: the person alone, or the whole shop's team. */
export type LayoutScope = "mine" | "shop"

const SCOPES: readonly LayoutScope[] = ["mine", "shop"]

/**
 * "Bu düzen: Yalnız benim için · Tüm mağaza için", over the save of
 * "Sayfayı düzenle", in the style of the ready layouts above it. Without
 * the right to change the shop's settings the shop's option stays,
 * switched off, and the line under it says why.
 */
export function ScopePicker({
  scope,
  onScope,
  canShop,
  personal,
}: {
  scope: LayoutScope
  onScope: (scope: LayoutScope) => void
  /** May change the shop's settings, so its layout. */
  canShop: boolean
  /** Keeps a layout of their own now: saving for the shop drops it. */
  personal: boolean
}) {
  const { t } = useTranslation()
  const hint = !canShop
    ? "shopReason"
    : scope === "mine"
      ? "mineHint"
      : personal
        ? "shopDropsMine"
        : "shopHint"
  return (
    <section className="flex flex-col gap-2" data-layout-scope={scope}>
      <h3 className="text-xs font-medium text-muted-foreground">{t(`${L}.label`)}</h3>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={scope}
        aria-label={t(`${L}.label`)}
        onValueChange={(next) => {
          const chosen = SCOPES.find((each) => each === next)
          if (chosen) {
            onScope(chosen)
          }
        }}
        className="w-full"
      >
        {SCOPES.map((each) => (
          <ToggleGroupItem
            key={each}
            value={each}
            disabled={each === "shop" && !canShop}
            className="flex-1"
          >
            {t(`${L}.${each}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-[13px] text-muted-foreground">{t(`${L}.${hint}`)}</p>
    </section>
  )
}
