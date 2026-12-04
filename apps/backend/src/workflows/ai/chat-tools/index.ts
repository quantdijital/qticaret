import { offerChatTool } from "../../../lib/ai/assistant/open-in-chat"
import { explainScreenTool, findScreenTool } from "../../../lib/ai/assistant/tools/navigate"
import { suggestFollowupsTool } from "../../../lib/ai/chat/tools/followups"
import { suggestNoteTool } from "../../../lib/ai/chat/tools/suggest-note"
import { NOTE_SUGGESTIONS_ON } from "../../../lib/ai/notes/suggestion"
import { showChartTool, showTableTool } from "../../../lib/ai/chat/tools/show"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { decide } from "../../../lib/staff/permissions"
import type { StaffRole } from "../../../lib/staff/permissions"
import { customersReportTool } from "./customers"
import { financeReportTool, stockReportTool } from "./finance-stock"
import { findOrderTool, findProductsTool } from "./find"
import { abandonedCartsTool } from "./carts"
import { marketplaceStatusTool } from "./marketplaces"
import { promotionsListTool } from "./promotions"
import { proposeActionTool } from "./propose"
import { ordersByProvinceTool } from "./provinces"
import { returnsReportTool } from "./returns"
import { reviewsSummaryTool } from "./reviews"
import { salesReportTool } from "./sales"
import { seoSummaryTool } from "./seo"
import { shippingDelaysTool } from "./shipping"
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
  // adr/0093 Ek 2026-12-07: read tools (2)
  returnsReportTool,
  abandonedCartsTool,
  reviewsSummaryTool,
  promotionsListTool,
  shippingDelaysTool,
  ordersByProvinceTool,
  marketplaceStatusTool,
  seoSummaryTool,
]

export const CHAT_TOOLS: readonly ChatTool[] = [
  ...CHAT_READ_TOOLS,
  showTableTool,
  showChartTool,
  findScreenTool,
  explainScreenTool,
  suggestFollowupsTool,
  // adr/0093 Ek 2026-12-06: a lasting preference offered as a note; kept only on a click
  ...(NOTE_SUGGESTIONS_ON ? [suggestNoteTool] : []),
  // adr/0093 Ek 2026-12-04: prepares a card; nothing is written until the person approves it
  proposeActionTool,
]

/**
 * The side assistant's tools (adr/0079 Ek 2026-12-03): its two screen
 * tools, the chat's read tools (the same records, so the same role
 * rule) and "Sohbette aç". No table, chart or follow-up tool: its reply
 * is short plain text, and what needs a table goes to the chat page.
 */
export const ASSISTANT_DATA_TOOLS: readonly ChatTool[] = [
  ...CHAT_READ_TOOLS,
  findScreenTool,
  explainScreenTool,
  offerChatTool,
]

/** The side assistant's tools for this person: `chatToolsFor` over its own list. */
export const assistantToolsFor = (
  role: StaffRole,
  enabledFeatures: ReadonlySet<string>
): ChatTool[] => chatToolsFor(role, enabledFeatures, ASSISTANT_DATA_TOOLS)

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
      (tool.anyFlag === undefined || tool.anyFlag.some((flag) => enabledFeatures.has(flag))) &&
      (tool.route === undefined || decide(role, "GET", tool.route).allowed)
  )
}
