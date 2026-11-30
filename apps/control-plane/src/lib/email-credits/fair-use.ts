import type { MedusaContainer } from "@medusajs/framework/types"
import { EMAIL_TRANSACTIONAL_FAIR_USE } from "@qticaret/types/control-plane"
import { emailSendingIn } from "../../workflows/modules"
import { istanbulMonth } from "../ai-credits/period"

type Container = Pick<MedusaContainer, "resolve">

/** Shops named in one warning at most (normally none or a handful). */
const LISTED_MAX = 50

/** The e-mail upkeep job runs every ten minutes: the check runs in the 06:00 UTC run, once a day. */
export const fairUseCheckDue = (now: Date): boolean =>
  now.getUTCHours() === 6 && now.getUTCMinutes() < 10

/**
 * Transactional e-mail is not metered but has a fair-use line per month
 * (docs/27 M2, `EMAIL_TRANSACTIONAL_FAIR_USE`). The shops past it this
 * month are named to the operators once a day, as a warning event the
 * log alerts carry (the control plane has no staff inbox yet): the shop
 * ids and counts only, never an address or content. Nothing is refused.
 */
export async function warnFairUse(
  container: Container,
  now: Date,
  warn: (event: string, fields: Record<string, unknown>) => void
): Promise<number> {
  const shops = await emailSendingIn(container).shopsPastStreamSince({
    stream: "transactional",
    // The relay's rows are by UTC day; the Istanbul month's first day is close enough for a warning
    fromDay: `${istanbulMonth(now)}-01`,
    limit: EMAIL_TRANSACTIONAL_FAIR_USE,
    take: LISTED_MAX,
  })
  if (shops.length > 0) {
    warn("cp.email_fair_use_passed", {
      fair_use: EMAIL_TRANSACTIONAL_FAIR_USE,
      shops: shops.map(({ tenantId, count }) => ({ tenant_id: tenantId, count })),
    })
  }
  return shops.length
}
