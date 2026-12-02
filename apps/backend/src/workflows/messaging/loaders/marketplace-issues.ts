import type { MedusaContainer } from "@medusajs/framework/types"
import type { StaffMarketplaceIssuesVars } from "../../../lib/messaging/templates"
import { ISSUE_TRIGGERS } from "../../../lib/marketplaces/issues"
import type { Loaded } from "./types"

const TRIGGERS: ReadonlySet<string> = new Set(ISSUE_TRIGGERS)

/** `channel|trigger|count` rows joined by `;`, as `workflows/marketplace/issues.ts` sends them. */
export function linesOf(raw: string | undefined): StaffMarketplaceIssuesVars["lines"] {
  return (raw ?? "").split(";").flatMap((row) => {
    const [channel, trigger, count] = row.split("|")
    const n = Number(count)
    return channel && trigger && TRIGGERS.has(trigger) && Number.isInteger(n) && n > 0
      ? [{ channel, trigger, count: n }]
      : []
  })
}

/** A marketplace alert as its sender counted it (its words come with the send, as the payment's). */
export function loadStaffMarketplaceIssues(
  _container: Pick<MedusaContainer, "resolve">,
  _resourceId: string,
  extra: Readonly<Record<string, string>>
): Promise<Loaded<StaffMarketplaceIssuesVars> | null> {
  const lines = linesOf(extra["lines"])
  return Promise.resolve(
    lines.length > 0
      ? {
          vars: {
            digest: extra["digest"] === "1",
            channel: extra["channel"] ?? lines[0]?.channel ?? "—",
            lines,
            remote_text:
              extra["remote_text"] === undefined || extra["remote_text"] === ""
                ? null
                : extra["remote_text"],
          },
          recipients: {},
          receiverId: null,
          resourceType: "marketplace_issue",
        }
      : null
  )
}
