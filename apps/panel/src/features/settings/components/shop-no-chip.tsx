import { Check, Copy } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { usePlan } from "@/features/settings/api/plan"
import { apiOrigin } from "@/lib/connection"

/** One read-only value with a copy button, in the page header's row. */
function CopyChip({
  label,
  value,
  copyValue = value,
  hint,
  copyLabel,
  copied: copiedText,
  mono,
  testId,
}: {
  label: string
  value: string
  /** What the button copies, when not the value as shown. */
  copyValue?: string
  hint: string
  copyLabel: string
  copied: string
  mono?: boolean
  testId: string
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <div
      data-testid={testId}
      className="flex h-9 min-w-0 items-center gap-2 rounded-md border pr-1 pl-3"
      title={hint}
    >
      <span className="shrink-0 text-[13px] text-muted-foreground">{label}</span>
      <span
        className={`min-w-0 truncate text-sm font-medium select-all ${mono ? "font-mono tabular-nums" : ""}`}
      >
        {value}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0"
        aria-label={copyLabel}
        onClick={() => {
          navigator.clipboard.writeText(copyValue).then(
            () => {
              setCopied(true)
              toast.success(copiedText)
            },
            // Refused without the page's clipboard permission: the value stays selectable
            () => toast.error(t("supportNo.copyFailed"))
          )
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  )
}

/**
 * The shop's support number and its panel's address (adr/0091 addendum
 * 2026-12-02 §6), read-only with copy buttons, beside Settings > Mağaza
 * profili's title. The number is the Mağaza No the signed plan document
 * gives (`GET /admin/plan`, signed in; owner and admin): what the owner
 * reads out to support, no longer part of any address or sign-in. The
 * address is this panel's own origin. Nothing while the shop has no number
 * (not connected to the platform) or the plan is not the reader's to see.
 */
export function ShopNoChip() {
  const { t } = useTranslation()
  const shopNo = usePlan()?.shop_no ?? null
  if (!shopNo) {
    return null
  }
  return (
    <>
      <CopyChip
        testId="support-no"
        label={t("supportNo.label")}
        value={shopNo}
        hint={t("supportNo.hint")}
        copyLabel={t("supportNo.copy")}
        copied={t("supportNo.copied")}
        mono
      />
      <CopyChip
        testId="panel-address"
        label={t("supportNo.address")}
        value={window.location.host}
        copyValue={apiOrigin()}
        hint={t("supportNo.addressHint")}
        copyLabel={t("supportNo.addressCopy")}
        copied={t("supportNo.addressCopied")}
      />
    </>
  )
}
