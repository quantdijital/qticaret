import { APP_ENTRY_CODE } from "@qticaret/types/control-plane"
import { escapeHtml } from "./invite"
import { format } from "./messages"
import type { OutgoingEmail } from "./transport"

/**
 * The staff app's entry code (adr/0094 Ek 2026-12-11 §5): six digits that
 * show the address's shops in the app, nothing more (no link, no shop
 * name: the mail says nothing a stranger reading it could use). To the
 * address as typed; its recipient and code are never logged.
 */
export function appEntryCodeEmail(to: string, code: string): OutgoingEmail {
  if (!APP_ENTRY_CODE.test(code)) {
    throw new Error("app entry code malformed")
  }
  const lines = [
    format("app_entry_code.intro", { code }),
    format("app_entry_code.expiry"),
    format("app_entry_code.ignore"),
  ]
  return {
    to,
    subject: format("app_entry_code.subject", { code }),
    text: lines.join("\n\n"),
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n"),
    template: "cp.app_entry_code",
  }
}
