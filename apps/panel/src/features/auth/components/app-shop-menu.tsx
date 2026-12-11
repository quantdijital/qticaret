import { Plus, Store } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { rememberedShops } from "@/lib/app/shops"
import { switchShop } from "@/lib/app/switch"
import { currentAppShop } from "@/lib/connection"

/**
 * The account menu's shops in the app (adr/0094 Ek 2026-12-11 §1.3): the
 * other remembered shops, each opened with its own kept session (or its
 * sign-in), and one more added through the entry screens.
 */
export function AppShopMenuItems() {
  const { t } = useTranslation()
  const current = currentAppShop()
  const others = rememberedShops().filter((shop) => shop.code !== current?.code)
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
        {t("appEntry.menuLabel")}
      </DropdownMenuLabel>
      {others.map((shop) => (
        <DropdownMenuItem
          key={shop.code}
          onSelect={() => {
            switchShop(shop.code)
          }}
        >
          <Store />
          <span className="truncate">{shop.name}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem
        onSelect={() => {
          switchShop(null)
        }}
      >
        <Plus />
        {t("appEntry.menuAdd")}
      </DropdownMenuItem>
    </>
  )
}
