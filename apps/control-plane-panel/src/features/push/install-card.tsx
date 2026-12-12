import { useState } from "react"
import { Smartphone, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { isIos, isPhone, isStandalone } from "./browser"
import {
  closeInstallCard,
  installCardClosed,
  promptInstall,
  useInstallOffer,
} from "./install-prompt"

const I = "account.install"

/**
 * "Paneli telefona kur" on the overview and "Hesabım" (adr/0094): on a phone only,
 * in a browser tab (not the panel already opened from the home screen),
 * until closed once (remembered in the browser). Android: the browser's
 * own install question held from boot (`install-prompt.ts`), or where
 * the menu has it once that is gone; iPhone: Safari has no question, so
 * the card says Share › Add to Home Screen.
 */
export function InstallCard() {
  const { t } = useTranslation()
  const offer = useInstallOffer()
  const [shown] = useState(() => isPhone() && !isStandalone())
  const [closed, setClosed] = useState(installCardClosed)
  if (!shown || closed) {
    return null
  }
  const close = () => {
    closeInstallCard()
    setClosed(true)
  }
  const install = () => {
    void promptInstall().then((installed) => {
      if (installed) {
        close()
      }
    })
  }
  const ios = isIos()
  return (
    <section
      aria-labelledby="install-card-title"
      data-slot="install-card"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-card"
    >
      <div className="flex items-start gap-2">
        <Smartphone aria-hidden className="mt-0.5 size-4 shrink-0" />
        <h2 id="install-card-title" className="min-w-0 flex-1 text-[15px] leading-6 font-semibold">
          {t(`${I}.title`)}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t(`${I}.close`)}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">{t(`${I}.text`)}</p>
      {!ios && offer ? (
        <div>
          <Button type="button" size="sm" onClick={install}>
            {t(`${I}.action`)}
          </Button>
        </div>
      ) : (
        <p className="text-sm leading-5">{t(ios ? `${I}.ios` : `${I}.android`)}</p>
      )}
    </section>
  )
}
