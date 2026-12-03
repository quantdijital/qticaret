import { explainScreenTool, findScreenTool } from "../../../lib/ai/assistant/tools/navigate"
import { suggestFollowupsTool } from "../../../lib/ai/chat/tools/followups"
import { showChartTool, showTableTool } from "../../../lib/ai/chat/tools/show"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { decide } from "../../../lib/staff/permissions"
import type { StaffRole } from "../../../lib/staff/permissions"
import { customersReportTool } from "./customers"
import { financeReportTool, stockReportTool } from "./finance-stock"
import { findOrderTool, findProductsTool } from "./find"
import { proposeActionTool } from "./propose"
import { salesReportTool } from "./sales"
import {
  catalogHealthTool,
  pendingTasksTool,
  recentOrdersTool,
  searchTermsTool,
  stockListTool,
} from "./shop"

/**
 * The chat page's tools (adr/0093 §2): a closed list in code. The read
 * tools call the panel's own report readers and nothing else: none runs
 * SQL the model wrote, calls an address, reads a file or changes a
 * thing. The two presentation tools build blocks from what the read
 * tools stored; the side assistant's two screen tools stay, so a reply
 * can still point to a screen; the follow-up questions close a reply.
 */
export const CHAT_READ_TOOLS: readonly ChatTool[] = [
  salesReportTool,
  customersReportTool,
  financeReportTool,
  stockReportTool,
  searchTermsTool,
  pendingTasksTool,
  catalogHealthTool,
  stockListTool,
  recentOrdersTool,
  // adr/0093 Ek 2026-12-04: what an action aims at
  findProductsTool,
  findOrderTool,
]

export const CHAT_TOOLS: readonly ChatTool[] = [
  ...CHAT_READ_TOOLS,
  showTableTool,
  showChartTool,
  findScreenTool,
  explainScreenTool,
  suggestFollowupsTool,
  // adr/0093 Ek 2026-12-04: prepares a card; nothing is written until the person approves it
  proposeActionTool,
]

/**
 * The tools this person's model may see this turn. A read tool is theirs
 * only when their role may `GET` the panel route it stands for
 * (`lib/staff/permissions.ts`, the same decision the route itself gets):
 * what the panel would not show them the chat does not read. A tool left
 * out is unknown to the loop: a call to it is refused.
 */
export function chatToolsFor(
  role: StaffRole,
  enabledFeatures: ReadonlySet<string>,
  tools: readonly ChatTool[] = CHAT_TOOLS
): ChatTool[] {
  return tools.filter(
    (tool) =>
      (tool.roles === undefined || tool.roles.includes(role)) &&
      (tool.flag === undefined || enabledFeatures.has(tool.flag)) &&
      (tool.route === undefined || decide(role, "GET", tool.route).allowed)
  )
}
