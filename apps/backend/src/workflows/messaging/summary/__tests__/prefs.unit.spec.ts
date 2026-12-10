import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { STAFF_ROLES_MODULE } from "../../../../modules/staff-roles"
import { summaryOffByLinkWorkflow } from "../prefs"

/**
 * The mail's way out: a member still on the team is turned off and the
 * change kept in the audit log as done by the link; anything else changes
 * nothing and is not told apart.
 */

const MEMBER = "user_01JABCDEFGHJKMNPQRSTVWXYZ0"
const GONE = "user_01JZYXWVTSRQPNMKJHGFEDCBA9"

jest.mock("../../../../lib/messaging/summary/token", () => ({
  userOfSummaryToken: (token: string) => (token.startsWith("user_") ? token : null),
}))

const saveSummaryPref = jest.fn(() => Promise.resolve({}))
const record = jest.fn(() => Promise.resolve())

function container() {
  const made = createMedusaContainer()
  made.register(MESSAGING_MODULE, asValue({ saveSummaryPref }))
  made.register(AUDIT_LOG_MODULE, asValue({ record }))
  made.register(
    STAFF_ROLES_MODULE,
    asValue({
      rolesOf: (ids: string[]) =>
        Promise.resolve(new Map(ids.filter((id) => id === MEMBER).map((id) => [id, "admin"]))),
    })
  )
  return made
}

const run = (token: string) =>
  summaryOffByLinkWorkflow(container()).run({ input: { token }, throwOnError: true })

beforeEach(() => {
  saveSummaryPref.mockClear()
  record.mockClear()
})

describe("summaryOffByLinkWorkflow", () => {
  it("turns that member's summary off and audits it as the link's doing", async () => {
    const { result } = await run(MEMBER)
    expect(result).toBe(true)
    expect(saveSummaryPref).toHaveBeenCalledWith(MEMBER, { subscribed: false })
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "mutation",
        action: "messaging.summary_off_by_link",
        actor_type: "link",
        actor_id: MEMBER,
        resource_type: "staff_summary_pref",
        resource_id: MEMBER,
      })
    )
  })

  it.each([
    ["a forged link", "forged"],
    ["a member off the team", GONE],
  ])("changes and records nothing for %s", async (_name, token) => {
    const { result } = await run(token)
    expect(result).toBe(false)
    expect(saveSummaryPref).not.toHaveBeenCalled()
    expect(record).not.toHaveBeenCalled()
  })
})
