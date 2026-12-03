import { useQuery } from "@tanstack/react-query"
import { BatteryLow, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { aiCreditsQuery, mayReadCredits } from "@/features/ai/api/credits"
import { AiCreditsExhausted } from "@/features/ai/components/ai-credits-exhausted"
import { useStaff } from "@/features/auth/api/staff"
import { AiCreditTopupDialog } from "@/features/settings/components/ai-credit-topup-dialog"

const L = "ai.credits.low"

/** One key per period and level: hidden once, it comes back at the next level or period. */
const lowBannerKey = (period: string, level: string) => `qt.panel.ai-credits-low:${period}:${level}`

function readHidden(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1"
  } catch {
    // Storage blocked: the banner shows on every visit
    return false
  }
}

/**
 * "Kredi azalınca haber ver" on the dashboard and on Settings > Yapay zekâ
 * (owner and admin): the platform's credits below the shop's line, or
 * none left, with "Kredi yükle" (the owner's; anyone else is told to let
 * the owner know). Its level is the server's (`alert` of the wallet);
 * hidden with ×, it stays hidden for that level of that period.
 */
export function AiCreditsLowBanner({ className }: { className?: string }) {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const wallet = useQuery({ ...aiCreditsQuery(), enabled: mayReadCredits(role) }).data
  const [hidden, setHidden] = useState<string | null>(null)
  const [topUp, setTopUp] = useState(false)
  if (!mayReadCredits(role) || !wallet?.available) {
    return null
  }
  const level = wallet.alert?.level
  if (level !== "low" && level !== "empty") {
    return null
  }
  const key = lowBannerKey(wallet.plan.renews_on, level)
  if (hidden === key || readHidden(key)) {
    return null
  }
  const left = wallet.plan.remaining + wallet.purchased.remaining
  const empty = level === "empty"
  return (
    <Alert
      role={empty ? "alert" : "status"}
      className={cn(
        empty
          ? "border-destructive/40 [&>svg]:text-destructive-text"
          : "border-warning/40 [&>svg]:text-warning-text",
        className
      )}
    >
      <BatteryLow aria-hidden="true" />
      <AlertTitle>{t(`${L}.${level}.title`)}</AlertTitle>
      <AlertDescription className="text-foreground">
        <span>
          {t(`${L}.${level}.text`, {
            left: formatCount(left),
            threshold: formatCount(wallet.alert?.threshold ?? 0),
          })}
        </span>
        <AiCreditsExhausted
          onTopUp={() => {
            setTopUp(true)
          }}
        />
      </AlertDescription>
      <AlertAction>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(`${L}.hide`)}
          onClick={() => {
            try {
              window.localStorage.setItem(key, "1")
            } catch {
              // Storage blocked: hidden for this visit only
            }
            setHidden(key)
          }}
        >
          <X />
        </Button>
      </AlertAction>
      {topUp ? (
        <AiCreditTopupDialog
          onClose={() => {
            setTopUp(false)
          }}
        />
      ) : null}
    </Alert>
  )
}
