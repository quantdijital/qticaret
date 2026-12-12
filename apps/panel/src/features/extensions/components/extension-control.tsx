import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { packagesLink } from "../links"
import type { ExtensionView } from "../state"
import { canSwitch } from "../state"
import type { Toggler } from "../use-toggle"

/**
 * An entry's control: its switch (held, with the reason, where the role
 * or the platform holds it), "Yükselt" to the packages, or a button that
 * opens its detail ("Bağla", "Tamamla", "Yönet", "Başlat").
 */
export function ExtensionControl({
  view,
  name,
  toggler,
  onOpen,
  describedBy,
}: {
  view: ExtensionView
  name: string
  toggler: Toggler
  onOpen: () => void
  describedBy?: string
}) {
  const { t } = useTranslation()
  const { entry, control, reading } = view
  if (control === "switch") {
    const toggle = entry.toggle
    const busy = toggle ? toggler.pending(toggle) : false
    return (
      <Switch
        checked={reading?.on === true}
        disabled={!toggle || !canSwitch(view) || busy}
        aria-label={name}
        aria-describedby={describedBy}
        title={view.lock ? t(`extensions.lock.${view.lock}`) : undefined}
        onClick={(event) => {
          event.stopPropagation()
        }}
        onCheckedChange={(enabled) => {
          if (toggle) {
            toggler.run(toggle, enabled, name)
          }
        }}
      />
    )
  }
  if (control === "upgrade") {
    return (
      <Button asChild variant="outline" size="sm">
        <Link
          {...packagesLink()}
          onClick={(event) => {
            event.stopPropagation()
          }}
        >
          {t("extensions.controls.upgrade")}
        </Link>
      </Button>
    )
  }
  return (
    <Button
      variant={control === "manage" ? "ghost" : "outline"}
      size="sm"
      aria-label={`${t(`extensions.controls.${control}`)}: ${name}`}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      className={control === "manage" ? "text-muted-foreground" : undefined}
    >
      {t(`extensions.controls.${control}`)}
    </Button>
  )
}
