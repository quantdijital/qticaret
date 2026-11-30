import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"

/**
 * The scheduling warning (docs/27 M2): the audience is larger than the
 * marketing e-mails left, so the campaign pauses past them and goes on
 * once a pack is paid or the month turns. Said only where the credits
 * stop a send (`enforced`); the numbers are the server's.
 */
export function CreditsShort({
  credits,
}: {
  credits: { enforced: boolean; remaining: number; short: number } | null | undefined
}) {
  const { t } = useTranslation()
  if (!credits?.enforced || credits.short <= 0) {
    return null
  }
  return (
    <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
      {t("emailCredits.short", {
        count: credits.short,
        remaining: formatCount(credits.remaining),
        short: formatCount(credits.short),
      })}
    </p>
  )
}
