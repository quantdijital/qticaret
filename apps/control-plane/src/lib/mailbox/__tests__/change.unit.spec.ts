import { changeMailboxes } from "../change"
import { MailboxProviderError } from "../provider"

const mockRun = jest.fn<Promise<unknown>, [unknown]>()
const mockLocked = jest.fn<unknown, [string]>()
const mockTenantOf = jest.fn()

jest.mock("../../../workflows/mailbox/change", () => ({
  mailboxChangeWorkflow: () => ({ run: mockRun }),
}))
jest.mock("../../../workflows/modules", () => ({
  tenantsIn: () => ({ tenantOf: mockTenantOf }),
}))
// Review D6: the lock records the shop it was taken for and runs the change
jest.mock("../lock", () => ({
  withMailDomainLock: (_container: unknown, tenantId: string, run: () => Promise<unknown>) => {
    mockLocked(tenantId)
    return run()
  },
}))
// The master key is not here: a stand-in seal that keeps the password out of sight
jest.mock("../secret", () => ({
  sealPassword: (_tenant: string, ref: string, password: string) =>
    Promise.resolve(`sealed:${ref}:${String(password.length)}`),
}))

const PASSWORD = "Gizli-Parola-2026"

function container() {
  const warn = jest.fn()
  return {
    warn,
    resolve: (() => ({ warn, error: warn, info: warn })) as never,
  }
}

const logged = (warn: jest.Mock) => JSON.stringify(warn.mock.calls)

describe("a mailbox change from the signed route (docs/27 M7)", () => {
  beforeEach(() => {
    mockRun.mockReset()
    mockTenantOf.mockReset()
    mockLocked.mockReset()
    mockTenantOf.mockResolvedValue({ status: "active" })
  })

  it("seals a typed password before the workflow and never answers it back", async () => {
    mockRun.mockResolvedValue({ result: { refusal: null } })
    const scope = container()
    const outcome = await changeMailboxes(scope, "ten_1", {
      action: "create",
      local_part: "ayse",
      name: "Ayşe",
      password: PASSWORD,
    })
    expect(outcome).toEqual({ kind: "done", passwordOnce: null })
    const input = JSON.stringify(mockRun.mock.calls)
    expect(input).not.toContain(PASSWORD)
    expect(mockRun.mock.calls[0]?.[0]).toMatchObject({
      input: {
        tenant_id: "ten_1",
        action: { action: "create", password: null },
        sealed_password: "sealed:ayse:17",
      },
    })
  })

  it("makes a strong password when none is typed and answers it once", async () => {
    mockRun.mockResolvedValue({ result: { refusal: null } })
    const outcome = await changeMailboxes(container(), "ten_1", {
      action: "reset_password",
      mailbox_id: "mbx_1",
      password: null,
    })
    expect(outcome.kind).toBe("done")
    const made = outcome.kind === "done" ? outcome.passwordOnce : null
    expect(made).toHaveLength(20)
    expect(JSON.stringify(mockRun.mock.calls)).not.toContain(made)
  })

  it("logs a failure by its code only: never the password, the address or the provider's words", async () => {
    mockRun.mockRejectedValue(
      Object.assign(new MailboxProviderError("rejected"), { detail: `ayse@x.com ${PASSWORD}` })
    )
    const scope = container()
    const outcome = await changeMailboxes(scope, "ten_1", {
      action: "create",
      local_part: "ayse",
      name: "Ayşe",
      password: PASSWORD,
    })
    expect(outcome).toEqual({ kind: "refused", reason: "provider_failed" })
    expect(logged(scope.warn)).toContain("cp.mailbox_change_failed")
    expect(logged(scope.warn)).not.toContain(PASSWORD)
    expect(logged(scope.warn)).not.toContain("ayse")
  })

  it("answers a provider's refusal by its key, anything else as unavailable", async () => {
    mockRun.mockRejectedValueOnce({ message: "mailbox_provider.exists" })
    expect(
      await changeMailboxes(container(), "ten_1", {
        action: "create",
        local_part: "ayse",
        name: "",
        password: null,
      })
    ).toEqual({ kind: "refused", reason: "taken" })
    mockRun.mockRejectedValueOnce(new Error(`database said ${PASSWORD}`))
    const scope = container()
    expect(await changeMailboxes(scope, "ten_1", { action: "check" })).toEqual({
      kind: "refused",
      reason: "unavailable",
    })
    expect(logged(scope.warn)).not.toContain(PASSWORD)
  })

  it("changes nothing for a suspended or closed shop", async () => {
    for (const status of ["suspended", "closing", "closed"]) {
      mockTenantOf.mockResolvedValueOnce({ status })
      expect(await changeMailboxes(container(), "ten_1", { action: "enable" })).toEqual({
        kind: "refused",
        reason: "unavailable",
      })
    }
    expect(mockRun).not.toHaveBeenCalled()
  })

  it("turns mailboxes on under the shop's mail domain lock, other changes without it (D6)", async () => {
    mockRun.mockResolvedValue({ result: { refusal: null } })
    await changeMailboxes(container(), "ten_1", { action: "enable" })
    expect(mockLocked).toHaveBeenCalledWith("ten_1")
    mockLocked.mockReset()
    await changeMailboxes(container(), "ten_1", { action: "check" })
    expect(mockLocked).not.toHaveBeenCalled()
    expect(mockRun).toHaveBeenCalledTimes(2)
  })
})
