import { staffMfaPolicy } from "../../../lib/staff"
import { mfaOnFor } from "../../staff/mfa"
import { mfaEnrolledOf } from "../mfa-gate"

jest.mock("../../../lib/staff", () => ({ staffMfaPolicy: jest.fn() }))
jest.mock("../../staff/mfa", () => ({ mfaOnFor: jest.fn() }))

const policy = staffMfaPolicy as jest.MockedFunction<typeof staffMfaPolicy>
const onFor = mfaOnFor as jest.MockedFunction<typeof mfaOnFor>

function containerFor(required: boolean) {
  const settings = { getSection: jest.fn(() => Promise.resolve({ staff_mfa_required: required })) }
  const users = {
    listUsers: jest.fn(() =>
      Promise.resolve([
        { id: "user_on", email: "On@Example.com" },
        { id: "user_off", email: "off@example.com" },
      ])
    ),
  }
  const resolve = jest.fn((name: string) => (name === "user" ? users : settings))
  return { container: { resolve }, settings, users }
}

beforeEach(() => {
  policy.mockReset()
  onFor.mockReset()
})

describe("mfaEnrolledOf (security review B2)", () => {
  it("is null where the environment cannot ask 2FA, reading nothing", async () => {
    policy.mockReturnValue("off")
    const { container } = containerFor(true)
    await expect(mfaEnrolledOf(container, ["user_on"])).resolves.toBeNull()
    expect(container.resolve).not.toHaveBeenCalled()
  })

  it("is null while the owner's switch is off", async () => {
    policy.mockReturnValue("required")
    const { container, users } = containerFor(false)
    await expect(mfaEnrolledOf(container, ["user_on"])).resolves.toBeNull()
    expect(users.listUsers).not.toHaveBeenCalled()
  })

  it("names the members with an enabled factor when the shop requires it", async () => {
    policy.mockReturnValue("required")
    onFor.mockResolvedValue(new Set(["on@example.com"]))
    const { container } = containerFor(true)
    const enrolled = await mfaEnrolledOf(container, ["user_on", "user_off"])
    expect(enrolled).toEqual(new Set(["user_on"]))
    expect(onFor).toHaveBeenCalledWith(container, ["On@Example.com", "off@example.com"])
  })

  it("is an empty set, not null, for no members when it is required", async () => {
    policy.mockReturnValue("required")
    const { container } = containerFor(true)
    await expect(mfaEnrolledOf(container, [])).resolves.toEqual(new Set())
  })
})
