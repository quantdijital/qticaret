import type { MessageLocale } from "../../errors/messages"
import type { StaffRole } from "../../staff/permissions"
import { isMessageLocale } from "../locale"

/**
 * Who gets the summary e-mail (pure): the shop's staff only, each by their
 * own word; without one, an owner does and anyone else does not. A user
 * without a role (taken off the team, or made outside the panel) gets
 * nothing whatever they said before.
 */

export interface SummaryRecipient {
  user_id: string
  email: string
  role: StaffRole
  locale: MessageLocale
}

export interface SummaryPref {
  subscribed: boolean | null
  locale: string
}

/** Whether a member gets it: their own word, else whether they are an owner. */
export const subscribedOf = (role: StaffRole, pref: SummaryPref | undefined): boolean =>
  pref?.subscribed ?? role === "owner"

/** The summary's language: their choice, else Turkish. */
export const localeOf = (pref: SummaryPref | undefined): MessageLocale =>
  pref && isMessageLocale(pref.locale) ? pref.locale : "tr"

export function summaryRecipients(
  users: readonly { id: string; email: string | null }[],
  roles: ReadonlyMap<string, StaffRole>,
  prefs: ReadonlyMap<string, SummaryPref>
): SummaryRecipient[] {
  return users.flatMap((user) => {
    const role = roles.get(user.id)
    const pref = prefs.get(user.id)
    if (!role || !user.email || !subscribedOf(role, pref)) {
      return []
    }
    return [{ user_id: user.id, email: user.email, role, locale: localeOf(pref) }]
  })
}
