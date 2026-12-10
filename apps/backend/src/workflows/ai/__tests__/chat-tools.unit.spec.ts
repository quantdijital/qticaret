import { CHAT_READ_TOOLS, CHAT_TOOLS, chatToolsFor } from "../chat-tools"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { showTableTool } from "../../../lib/ai/chat/tools/show"

/** adr/0093 §2: a read tool is a person's only when their role may GET the panel route it stands for. */
describe("chat tools by role", () => {
  const none = new Set<string>()
  const staffTool = { ...CHAT_READ_TOOLS[0], id: "staff_list", route: "/admin/staff" } as ChatTool

  it("names a panel route on every read tool", () => {
    for (const tool of CHAT_READ_TOOLS) {
      expect(tool.route).toMatch(/^\/admin\//)
    }
  })

  it("leaves out a tool whose route the role may not read", () => {
    const tools = [...CHAT_TOOLS, staffTool]
    const idsFor = (role: "owner" | "readonly" | "operations") =>
      chatToolsFor(role, none, tools).map((tool) => tool.id)

    expect(idsFor("owner")).toContain("staff_list")
    expect(idsFor("readonly")).not.toContain("staff_list")
    expect(idsFor("operations")).not.toContain("staff_list")
    // The tools with no route of their own (showing, screens) stay for everyone
    expect(idsFor("readonly")).toEqual(expect.arrayContaining(["show_table", "show_chart"]))
  })

  it("leaves out a tool whose flag is off or whose roles do not name the person's", () => {
    const routeless: ChatTool = showTableTool
    const flagged: ChatTool = { ...routeless, id: "flagged", flag: "some.flag" }
    const owners: ChatTool = { ...routeless, id: "owners", roles: ["owner"] }
    const ids = (role: "owner" | "admin", features: Set<string>) =>
      chatToolsFor(role, features, [flagged, owners]).map((tool) => tool.id)

    expect(ids("owner", none)).toEqual(["owners"])
    expect(ids("admin", new Set(["some.flag"]))).toEqual(["flagged"])
  })
})
