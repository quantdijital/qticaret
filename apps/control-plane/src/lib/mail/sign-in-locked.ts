import { escapeHtml } from "./invite"
import { format } from "./messages"
import type { OutgoingEmail } from "./transport"

/**
 * A staff login locked after failed sign-ins (adr/0091 Ek 2026-12-02 §4.3):
 * when, for how long, and what to do. To the member's own address, at most
 * once a day; no link (nothing to click in a mail about someone guessing).
 */
export function signInLockedEmail(to: string, at: string, minutes: number): OutgoingEmail {
  const lines = [
    format("sign_in_locked.intro", { at, minutes: String(minutes) }),
    format("sign_in_locked.if_you"),
    format("sign_in_locked.not_you"),
  ]
  return {
    to,
    subject: format("sign_in_locked.subject"),
    text: lines.join("\n\n"),
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n"),
    template: "cp.sign_in_lockout_notice",
  }
}
