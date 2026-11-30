import { useQuery } from "@tanstack/react-query"
import { Check, Copy } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { publicConfigQuery } from "@/features/auth/components/staff-turnstile"

/**
 * The shop's Mağaza No (owner decision 2026-11-29), read-only with a copy
 * button: what the owner types at the platform's panel entry. From the
 * signed plan document, through the sign-in page's public settings; nothing
 * while the shop has none (not connected to the platform).
 */
export function ShopNoChip() {
  const { t } = useTranslation()
  const config = useQuery(publicConfigQuery())
  const [copied, setCopied] = useState(false)
  const shopNo = config.data?.shop_no ?? null
  if (!shopNo) {
    return null
  }
  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-1.5" title={t("shopNo.hint")}>
      <span className="text-[13px] text-muted-foreground">{t("shopNo.label")}</span>
      <span className="font-mono text-sm font-medium tabular-nums select-all">{shopNo}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={t("shopNo.copy")}
        onClick={() => {
          navigator.clipboard.writeText(shopNo).then(
            () => {
              setCopied(true)
              toast.success(t("shopNo.copied"))
            },
            // Refused without the page's clipboard permission: the number stays selectable
            () => toast.error(t("shopNo.copyFailed"))
          )
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  )
}
