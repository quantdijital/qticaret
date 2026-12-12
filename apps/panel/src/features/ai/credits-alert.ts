import { BatteryLow } from "lucide-react"
import type { TFunction } from "i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0

/**
 * The bell's words for "Kredi azalınca haber ver" (`ai.credits_low`,
 * `ai.credits_empty`; owner and admin): the credits left and the line,
 * opening Settings > Yapay zekâ where "Kredi yükle" is. The data the
 * backend writes: `{ kind: "ai_credits", level, left, threshold }`. Null
 * for any other alert.
 */
export function aiCreditsAlert(t: TFunction, data: Record<string, unknown>) {
  if (data["kind"] !== "ai_credits") {
    return null
  }
  const empty = data["level"] === "empty"
  return {
    title: t(empty ? "ai.credits.low.empty.title" : "ai.credits.low.low.title"),
    description: empty
      ? t("ai.credits.low.empty.bell")
      : t("ai.credits.low.low.bell", {
          left: formatCount(count(data["left"])),
          threshold: formatCount(count(data["threshold"])),
        }),
    Icon: BatteryLow,
    tone: empty ? "bg-destructive-soft text-destructive-text" : "bg-warning-soft text-warning-text",
    link: {
      to: "/extensions/$id" as const,
      search: { part: "setup" },
      params: { id: "ai_credits" },
    },
  }
}
