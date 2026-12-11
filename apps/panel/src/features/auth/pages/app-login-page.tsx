import { Store } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { currentAppShop } from "@/lib/connection"
import { AppEntryPage } from "./app-entry-page"
import { LoginPage } from "./login-page"

/**
 * The app's `/login` (adr/0094 Ek 2026-12-11): the entry screens until a
 * shop is chosen, then that shop's own sign-in (password, 2FA) with the
 * shop named above it and a way to choose another.
 */
export function AppLoginPage() {
  const { t } = useTranslation()
  const shop = currentAppShop()
  const [choosing, setChoosing] = useState(shop === null)
  if (choosing || !shop) {
    return (
      <AppEntryPage
        {...(shop
          ? {
              onBack: () => {
                setChoosing(false)
              },
            }
          : {})}
      />
    )
  }
  return (
    <LoginPage
      shopLine={
        <div className="mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {t("appEntry.shopLine", { name: shop.name })}
          </span>
          <Button
            variant="link"
            className="h-auto px-0 text-[13px]"
            onClick={() => {
              setChoosing(true)
            }}
          >
            {t("appEntry.change")}
          </Button>
        </div>
      }
    />
  )
}
