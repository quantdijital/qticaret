import { Copy } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"

/**
 * A shop's Mağaza No (owner decision 2026-11-29) with a copy button: staff
 * read it out or paste it to the owner. Selectable for a browser that
 * refuses the clipboard. A press never opens the row it sits in.
 */
export function ShopNo({ shopNo, className }: { shopNo: string; className?: string }) {
  const { t } = useTranslation()
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="text-muted-foreground">{t("shopNo.label")}</span>
      <span className="font-mono tabular-nums select-all">{shopNo}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={t("shopNo.copy")}
        onClick={(event) => {
          event.stopPropagation()
          navigator.clipboard.writeText(shopNo).then(
            () => toast.success(t("shopNo.copied")),
            () => toast.error(t("common.copyFailed"))
          )
        }}
      >
        <Copy className="size-3.5" />
      </Button>
    </span>
  )
}
