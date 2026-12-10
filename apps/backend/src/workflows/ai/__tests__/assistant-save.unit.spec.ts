import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import { customersReportTool } from "../chat-tools/customers"
import type { AssistantSaveInput } from "../steps/assistant-save"
import { assistantSaveStep } from "../steps/assistant-save"

/**
 * #689 review, low 2: a side assistant turn that read customers is written
 * to the audit trail as a read of personal data, as the chat page's is.
 */

const order: string[] = []
const store = {
  get: jest.fn(() => Promise.resolve(null)),
  put: jest.fn(),
  remove: jest.fn(),
  removeUser: jest.fn(),
}

jest.mock("../../../lib/ai/assistant/conversation", () => ({
  ...jest.requireActual<object>("../../../lib/ai/assistant/conversation"),
  conversationStore: () => store,
  saveConversation: jest.fn(() => {
    order.push("save")
    return Promise.resolve()
  }),
}))

const audit = { record: jest.fn() }

const workflow = createWorkflow("test-assistant-save", (input: AssistantSaveInput) => {
  return new WorkflowResponse(assistantSaveStep(input))
})

const run = (input: Partial<AssistantSaveInput>) => {
  const container = createMedusaContainer()
  container.register(AUDIT_LOG_MODULE, asValue(audit))
  return workflow(container).run({
    input: {
      conversation_id: "aiconv_00000000000000000000000000000001",
      record: { user_id: "user_1", created_at: 0, updated_at: 0, messages: [] },
      sensitive: [],
      audit: { actor_type: "user", actor_id: "user_1", request_id: "req_1", ip: null },
      action: "POST /admin/ai/assistant/turns",
      ...input,
    },
    throwOnError: true,
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  order.length = 0
  audit.record.mockImplementation(() => {
    order.push("audit")
    return Promise.resolve()
  })
})

describe("the side assistant's save", () => {
  it("writes a sensitive read before keeping a turn that read customers", async () => {
    await run({ sensitive: ["customer"] })

    expect(audit.record).toHaveBeenCalledTimes(1)
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "sensitive_read",
        action: "POST /admin/ai/assistant/turns",
        resource_type: "customer",
        actor_id: "user_1",
        changes: { tool: "customers_report" },
      })
    )
    expect(order).toEqual(["audit", "save"])
  })

  it("writes nothing for a turn that read no customer or did not answer", async () => {
    await run({ sensitive: [] })
    await run({ sensitive: ["customer"], record: null })

    expect(audit.record).not.toHaveBeenCalled()
  })
})

describe("the customers report's description", () => {
  it("says nothing only the chat page does: the real name is not always shown", () => {
    expect(customersReportTool.description).not.toMatch(/is shown the real name/)
    expect(customersReportTool.description).toContain("alias")
  })
})
