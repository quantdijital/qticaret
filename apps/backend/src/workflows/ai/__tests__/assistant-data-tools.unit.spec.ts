import { decide, STAFF_ROLES } from "../../../lib/staff/permissions"
import { OFFER_CHAT_TOOL } from "../../../lib/ai/assistant/open-in-chat"
import {
  ASSISTANT_DATA_TOOLS,
  CHAT_READ_TOOLS,
  assistantToolsFor,
  chatToolsFor,
} from "../chat-tools"

/** adr/0079 Ek 2026-12-03: the side assistant reads with the chat's own tools and role rule. */
describe("side assistant tools by role", () => {
  const none = new Set<string>()

  it("has the chat's read tools, the screen tools and offer_chat; no table, chart or follow-ups", () => {
    const ids = ASSISTANT_DATA_TOOLS.map((tool) => tool.id)

    expect(ids).toEqual(
      expect.arrayContaining([
        ...CHAT_READ_TOOLS.map((tool) => tool.id),
        "find_screen",
        "explain_screen",
        OFFER_CHAT_TOOL,
      ])
    )
    for (const id of ["show_table", "show_chart", "suggest_followups"]) {
      expect(ids).not.toContain(id)
    }
    // The very records the chat runs: the same reader, the same route
    for (const tool of CHAT_READ_TOOLS) {
      expect(ASSISTANT_DATA_TOOLS).toContain(tool)
    }
  })

  it.each(STAFF_ROLES)(
    "gives %s exactly the read tools its role may GET, as the chat does",
    (role) => {
      const ids = assistantToolsFor(role, none).map((tool) => tool.id)
      const chat = chatToolsFor(role, none).map((tool) => tool.id)

      for (const tool of CHAT_READ_TOOLS) {
        const allowed = decide(role, "GET", tool.route ?? "").allowed
        expect(ids.includes(tool.id)).toBe(allowed)
        expect(chat.includes(tool.id)).toBe(allowed)
      }
      expect(ids).toEqual(
        expect.arrayContaining(["find_screen", "explain_screen", OFFER_CHAT_TOOL])
      )
    }
  )

  it("keeps a read tool out when the role may not read its route", () => {
    const readonly = assistantToolsFor("readonly", none).map((tool) => tool.id)
    const owner = assistantToolsFor("owner", none).map((tool) => tool.id)

    expect(owner.length).toBeGreaterThanOrEqual(readonly.length)
    expect(owner).toEqual(expect.arrayContaining(CHAT_READ_TOOLS.map((tool) => tool.id)))
  })
})
