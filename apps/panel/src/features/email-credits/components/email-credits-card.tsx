import { useQuery } from "@tanstack/react-query"
import { Hourglass } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Progress } from "@qticaret/admin-ui/ui/progress"
import { formatCount, formatDate } from "@qticaret/admin-ui/lib/format"
import { formatMinorMoney } from "@/features/ai/api/credits"
import { useStaff } from "@/features/auth/api/staff"
import {
  emailCreditsQuery,
  mayReadEmailCredits,
  renewsOn,
} from "@/features/email-credits/api/email-credits"
import type { EmailCreditsWallet } from "@/features/email-credits/api/email-credits"
import { EmailPackDialog } from "./email-pack-dialog"
import { purchasesAllowed } from "@/lib/connection"

const E = "emailCredits"

/**
 * "Pazarlama e-postası" (docs/27 M2): the month's allowance left of the
 * whole and when it renews, a bar repeating it, the bought e-mails (they
 * do not expire), an open request and "Ek paket al" (the owner's alone).
 * On the campaigns screen and in Settings beside the AI credits. Drawn
 * only where the credits stop a campaign (the relay sends) and the
 * control plane answers: elsewhere, and while loading, nothing at all.
 */
export function EmailCreditsCard() {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const credits = useQuery({ ...emailCreditsQuery(), enabled: mayReadEmailCredits(role) })
  const [buying, setBuying] = useState(false)
  const wallet = credits.data
  if (!mayReadEmailCredits(role) || !wallet?.available || !wallet.enforced) {
    return null
  }
  const owner = role === "owner"
  const exhausted = wallet.remaining === 0
  const pending = wallet.pending_order
  // Packs are bought on the web panel only (purchasesAllowed)
  const canBuy = purchasesAllowed() && owner && pending === null && wallet.packs.length > 0

  return (
    <SectionCard
      title={t(`${E}.title`)}
      description={t(`${E}.description`)}
      action={
        canBuy ? (
          <Button
            type="button"
            size="sm"
            variant={exhausted ? "default" : "outline"}
            onClick={() => {
              setBuying(true)
            }}
          >
            {t(`${E}.buy`)}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-3 text-[13px]">
        <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
          {exhausted ? (
            <p className="text-sm font-medium text-destructive-text">{t(`${E}.exhausted`)}</p>
          ) : null}
          <Balance wallet={wallet} />
        </div>
        {pending && purchasesAllowed() ? (
          <Alert role="status">
            <Hourglass aria-hidden="true" />
            <AlertDescription className="text-foreground">
              <span>{t(`${E}.pending`)}</span>
              <span className="text-muted-foreground">
                {t(`${E}.pendingPack`, {
                  emails: formatCount(pending.pack.credits),
                  amount: formatMinorMoney(pending.pack.amount, pending.pack.currency),
                })}
              </span>
            </AlertDescription>
          </Alert>
        ) : null}
        {purchasesAllowed() && owner && pending === null && wallet.packs.length === 0 ? (
          <p className="text-muted-foreground">{t(`${E}.noPacks`)}</p>
        ) : null}
      </div>
      {buying ? (
        <EmailPackDialog
          onClose={() => {
            setBuying(false)
          }}
        />
      ) : null}
    </SectionCard>
  )
}

/** The month's allowance (with a bar when there is one), then the bought e-mails while any are left. */
function Balance({ wallet }: { wallet: EmailCreditsWallet }) {
  const { t } = useTranslation()
  const allowance = wallet.plan_allowance
  const numbers = {
    remaining: formatCount(wallet.plan_balance),
    allowance: formatCount(allowance),
  }
  const renews = formatDate(renewsOn(wallet.plan_period))
  return (
    <>
      {allowance > 0 ? (
        <>
          <p className="flex flex-wrap gap-x-2">
            <span className="font-medium tabular-nums">{t(`${E}.planOf`, numbers)}</span>
            <span className="text-muted-foreground">{t(`${E}.renews`, { date: renews })}</span>
          </p>
          <Progress
            className="max-w-sm"
            value={Math.min(100, Math.round((wallet.plan_balance / allowance) * 100))}
            aria-label={t(`${E}.bar`)}
            getValueLabel={() => t(`${E}.barValue`, numbers)}
          />
        </>
      ) : (
        <p className="text-muted-foreground">{t(`${E}.noAllowance`)}</p>
      )}
      {wallet.purchased_balance > 0 ? (
        <p className="font-medium tabular-nums">
          {t(`${E}.purchased`, { emails: formatCount(wallet.purchased_balance) })}
        </p>
      ) : null}
    </>
  )
}
