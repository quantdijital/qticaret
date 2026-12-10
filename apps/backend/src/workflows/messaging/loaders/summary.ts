import type { MedusaContainer } from "@medusajs/framework/types"
import { periodFromKey } from "../../../lib/messaging/summary/period"
import type { StaffSummaryVars } from "../../../lib/messaging/templates"
import { readSummaryFacts } from "../summary/read"
import { summaryRecipientsOf, tipWantedFor, varsFor } from "../summary/send"
import type { Loaded } from "./types"
import { localeField } from "./types"

const KEY = /^(sample:)?(daily|weekly):(\d{4}-\d{2}-\d{2}):(user_[0-9A-Z]{26})(?::\d+)?$/

/**
 * A summary e-mail read again from its key (`kind:period:user`, a
 * sample's `sample:` before it), for a send tried again: the member's
 * address and role as they are now, so one taken off the team gets
 * nothing, and the period's numbers read anew.
 */
export async function loadStaffSummary(
  container: Pick<MedusaContainer, "resolve">,
  resourceId: string
): Promise<Loaded<StaffSummaryVars> | null> {
  const match = KEY.exec(resourceId)
  if (!match?.[2] || !match[3] || !match[4]) {
    return null
  }
  const kind = match[2] as "daily" | "weekly"
  const period = periodFromKey(kind, match[3])
  const sample = match[1] !== undefined
  // A period's send goes only to a member still subscribed; a sample to whoever asked
  const [recipient] = await summaryRecipientsOf(container, { user_id: match[4], anyway: sample })
  if (!period || !recipient) {
    return null
  }
  const facts = await readSummaryFacts(container as MedusaContainer, period)
  return {
    vars: varsFor(facts, recipient, period, {
      sample,
      tip: sample || (await tipWantedFor(container, kind, period.to)),
    }),
    recipients: { email: recipient.email },
    receiverId: null,
    resourceType: "staff_summary",
    ...localeField(recipient.locale),
  }
}
