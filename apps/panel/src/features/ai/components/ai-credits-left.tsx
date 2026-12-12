import { useQuery } from "@tanstack/react-query"
import { Coins } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "@tanstack/react-router"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { aiCreditsQuery, mayReadCredits } from "@/features/ai/api/credits"
import { useStaff } from "@/features/auth/api/staff"

/**
 * The platform credits left, small, where AI is used (the chat's header,
 * 2026-12-03): this month's grant and the topped-up credits together, a
 * link to Settings › Yapay zekâ where the card says the rest and tops up.
 * Only for those who read the wallet (owner, admin) and while the credits
 * are available; nothing otherwise. The number is the server's.
 */
export function AiCreditsLeft() {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const wallet = useQuery({ ...aiCreditsQuery(), enabled: mayReadCredits(role) }).data
  if (!mayReadCredits(role) || !wallet?.available) {
    return null
  }
  const left = formatCount(wallet.plan.remaining + wallet.purchased.remaining)
  const out = wallet.plan.remaining + wallet.purchased.remaining === 0
  return (
    <Link
      to="/extensions/$id"
      params={{ id: "ai_credits" }}
      search={{ part: "setup" }}
      data-slot="ai-credits-left"
      aria-label={t("ai.credits.leftLabel", { credits: left })}
      title={t("ai.credits.leftLabel", { credits: left })}
      className={
        out
          ? "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-destructive-text hover:bg-muted"
          : "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground"
      }
    >
      <Coins aria-hidden="true" className="size-3.5" />
      {t("ai.credits.left", { credits: left })}
    </Link>
  )
}
