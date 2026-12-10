import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { STOREFRONT_REQUESTER } from "../../lib/ai/registry/search-tasks"
import { AI_MODULE } from "../../modules/ai"
import type AiModuleService from "../../modules/ai/service"
import { usageReportOf, usageWindowOf } from "../../modules/ai/usage-report"
import type {
  AiUsagePeriod,
  AiUsageReportData,
  AiUsageRequesterLine,
} from "../../modules/ai/usage-report"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Who asked: a staff member by name (their address when they gave no
 * name), the storefront's search, or the shop's jobs and members since
 * gone (`system`: their id was emptied, docs/kvkk-envanter.md §4).
 */
export type AiUsageRequester = AiUsageRequesterLine & {
  kind: "staff" | "storefront" | "system"
  name: string | null
}

export type AiUsageReport = Omit<AiUsageReportData, "requesters"> & {
  requesters: AiUsageRequester[]
}

/** Staff accounts by id, named; a deleted one is not there. */
async function staffNames(container: Container, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map()
  }
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ id: ids }, { select: ["id", "email", "first_name", "last_name"], take: null })
  return new Map(
    users.map((user) => [
      user.id,
      [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email,
    ])
  )
}

/**
 * The usage report of a period ("Yapay zekâ kullanımı"): the database's
 * sums folded (`usageReportOf`) and each requester named. Owner and admin
 * only (`/admin/ai/usage*`, `ai_usage.export`): staff names go to them
 * alone. Calls and credits, and the own key's tokens; never a cost.
 */
export async function aiUsageReport(
  container: Container,
  query: { period: AiUsagePeriod; from?: string | undefined; to?: string | undefined },
  now: Date = new Date()
): Promise<AiUsageReport> {
  const custom =
    query.period === "custom" && query.from !== undefined && query.to !== undefined
      ? { from: query.from, to: query.to }
      : undefined
  const window = usageWindowOf(query.period, now, custom)
  const rows = await container.resolve<AiModuleService>(AI_MODULE).usageReportRows(window)
  const report = usageReportOf(window, rows)
  const ids = report.requesters.flatMap((line) =>
    line.id !== null && line.id !== STOREFRONT_REQUESTER ? [line.id] : []
  )
  const names = await staffNames(container, ids)
  return {
    ...report,
    requesters: report.requesters.map((line): AiUsageRequester => {
      if (line.id === STOREFRONT_REQUESTER) {
        return { ...line, kind: "storefront", name: null }
      }
      if (line.id === null) {
        return { ...line, kind: "system", name: null }
      }
      // A member no longer in the user list keeps their id until it is emptied: no name
      return { ...line, kind: "staff", name: names.get(line.id) ?? null }
    }),
  }
}
