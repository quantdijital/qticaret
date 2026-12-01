import { LifeBuoy } from "lucide-react"
import type { TFunction } from "i18next"
import { SUPPORT_ID } from "./search"

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/**
 * The bell's words for a platform answer on a support request (adr/0061 Ek
 * "Destek talepleri", `support.reply`, the owner's): the request's number
 * and subject, opening the request's page under Settings › Destek. The data the
 * backend writes: `{ kind: "support_reply", request_id, number, subject }`.
 * Null for any other alert.
 */
export function supportReplyAlert(t: TFunction, data: Record<string, unknown>) {
  if (data["kind"] !== "support_reply") {
    return null
  }
  const id = text(data["request_id"])
  const number = typeof data["number"] === "number" ? data["number"] : null
  const subject = text(data["subject"])
  return {
    title: number
      ? t("supportDesk.alert.title", { number })
      : t("supportDesk.alert.titleUnnumbered"),
    description: subject || t("supportDesk.alert.description"),
    Icon: LifeBuoy,
    tone: "bg-info-soft text-info-text",
    link: SUPPORT_ID.test(id)
      ? { to: "/settings/support/$id" as const, search: {}, params: { id } }
      : { to: "/settings/support" as const, search: {}, params: {} },
  }
}
