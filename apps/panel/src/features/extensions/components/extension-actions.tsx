import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { packagesLink, toolScreenOf } from "../links"
import { canSwitch } from "../state"
import type { ExtensionView } from "../state"
import type { Toggler } from "../use-toggle"

const C = "extensions.controls"

/**
 * The page's actions: one primary by what the entry is (Aç or Kapat for a
 * switch, Bağla, Tamamla or Yönet to its Kurulum, Yükselt to the
 * packages, Aç to a tool's own screen), and the tool's screen beside a
 * switch that has one (a marketplace's channel).
 */
export function ExtensionActions({
  view,
  name,
  toggler,
  hasSetup,
  onSetup,
}: {
  view: ExtensionView
  name: string
  toggler: Toggler
  hasSetup: boolean
  onSetup: () => void
}) {
  const { t } = useTranslation()
  const { entry, control, reading, lock } = view
  const tool = toolScreenOf(entry.id)
  const toolButton = (primary: boolean) =>
    tool ? (
      <Button asChild variant={primary ? "default" : "outline"}>
        <Link {...tool}>{t("extensions.page.openTool")}</Link>
      </Button>
    ) : null

  if (control === "upgrade") {
    return (
      <Button asChild>
        <Link {...packagesLink()}>{t(`${C}.upgrade`)}</Link>
      </Button>
    )
  }
  if (control === "switch") {
    const toggle = entry.toggle
    const on = reading?.on === true
    return (
      <>
        {toolButton(false)}
        <Button
          variant={on ? "outline" : "default"}
          disabled={!toggle || !canSwitch(view) || toggler.pending(toggle)}
          title={lock ? t(`extensions.lock.${lock}`) : undefined}
          onClick={() => {
            if (toggle) {
              toggler.run(toggle, !on, name)
            }
          }}
        >
          {t(on ? "extensions.page.turnOff" : "extensions.page.turnOn")}
        </Button>
      </>
    )
  }
  // A tool whose work is on its own screen: that screen is the action
  if (!hasSetup) {
    return toolButton(true)
  }
  return (
    <Button variant={control === "manage" ? "outline" : "default"} onClick={onSetup}>
      {t(`${C}.${control}`)}
    </Button>
  )
}
