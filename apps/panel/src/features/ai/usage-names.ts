import type { TFunction } from "i18next"
import type { AiUsageRequester } from "@/features/ai/api/usage-report"

const U = "ai.usageReport"

/** A task's name: the usage screen's own word first ("Sohbet ve yardımcı"), then the AI pages'. */
export const usageTaskName = (t: TFunction, id: string): string =>
  t(`${U}.taskNames.${id}`, { defaultValue: t(`ai.tasks.${id}`, { defaultValue: id }) })

/** Who asked, as the owner reads it: a name, the storefront's search, or the shop's jobs. */
export const requesterName = (t: TFunction, line: AiUsageRequester): string =>
  line.kind === "storefront"
    ? t(`${U}.storefront`)
    : line.kind === "system"
      ? t(`${U}.system`)
      : (line.name ?? t(`${U}.formerStaff`))
