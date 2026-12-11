import { Lock } from "lucide-react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { Line } from "../facts"
import { useLineText } from "../text"
import type { ExtensionStatus } from "../state"

const DOT: Partial<Record<ExtensionStatus, string>> = {
  on: "bg-success",
  attention: "bg-warning",
  off: "bg-muted-foreground/40",
  loading: "bg-muted-foreground/25",
}

/**
 * Where an entry stands, in words with a small dot that supports them
 * (docs/18 §7): green running, amber waiting for the shop, grey off; a
 * lock for one the package does not hold.
 */
export function ExtensionStatusLine({
  status,
  live,
  className,
}: {
  status: ExtensionStatus
  live: Line | undefined
  className?: string
}) {
  const { t } = useTranslation()
  const text = useLineText()
  if (status === "tool") {
    return null
  }
  if (status === "not_in_package") {
    return (
      <span
        className={cn("flex items-center gap-1.5 text-[13px] text-muted-foreground", className)}
      >
        <Lock aria-hidden="true" className="size-3.5 shrink-0" />
        {t("extensions.notInPackage")}
      </span>
    )
  }
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-2 text-[13px] text-foreground/85 tabular-nums",
        status === "loading" && "text-muted-foreground",
        className
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT[status])} />
      <span className="truncate">
        {status === "loading" ? t("extensions.live.loading") : text(live)}
      </span>
    </span>
  )
}
