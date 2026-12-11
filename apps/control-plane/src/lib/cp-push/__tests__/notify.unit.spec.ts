import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { sendAlertPushWorkflow } from "../../../workflows/cp-push/send-alert"
import { notifyStaff, notifyStaffLater } from "../notify"

/**
 * The one way the control plane tells its staff of an event (adr/0094 Ek
 * 2026-12-11): never the triggering event's failure, and the only door to
 * a push. The guard below keeps every send behind it.
 */

jest.mock("../../../workflows/cp-push/send-alert", () => ({ sendAlertPushWorkflow: jest.fn() }))

const workflow = sendAlertPushWorkflow as unknown as jest.Mock
const run = jest.fn()

// Shapes only, not a real key pair
const VAPID_ENV = {
  CP_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  CP_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  CP_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}
const withVapid = (on: boolean) => {
  for (const [name, value] of Object.entries(VAPID_ENV)) {
    if (on) {
      process.env[name] = value
    } else {
      Reflect.deleteProperty(process.env, name)
    }
  }
}

const logger = { warn: jest.fn() }
const container = { resolve: jest.fn(() => logger) }
const ALERT = { kind: "shop.unhealthy", tenant_id: "ten_1", detail: "health" } as const

beforeEach(() => {
  jest.clearAllMocks()
  workflow.mockReturnValue({ run })
  run.mockResolvedValue({ result: undefined })
})
afterEach(() => {
  withVapid(false)
})

describe("notifyStaff", () => {
  it("with no VAPID pair plans nothing", async () => {
    withVapid(false)
    await expect(notifyStaff(container, ALERT)).resolves.toBeUndefined()
    expect(workflow).not.toHaveBeenCalled()
    expect(container.resolve).not.toHaveBeenCalled()
  })

  it("runs the alert's workflow with the alert", async () => {
    withVapid(true)
    await notifyStaff(container, ALERT)
    expect(run).toHaveBeenCalledWith({ input: ALERT })
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it("swallows the workflow's failure, logging the kind and a code only", async () => {
    withVapid(true)
    run.mockRejectedValue(new Error("push service down for https://fcm.googleapis.com/secret"))
    await expect(notifyStaff(container, ALERT)).resolves.toBeUndefined()
    expect(logger.warn).toHaveBeenCalledTimes(1)
    const line = String((logger.warn.mock.calls[0] as unknown[])[0])
    expect(line).toContain("cp.push_alert_failed")
    expect(line).toContain("shop.unhealthy")
    expect(line).not.toContain("fcm.googleapis.com/secret")
  })

  it("swallows a workflow that throws before it runs", async () => {
    withVapid(true)
    workflow.mockImplementation(() => {
      throw new Error("not loaded")
    })
    await expect(notifyStaff(container, ALERT)).resolves.toBeUndefined()
    expect(logger.warn).toHaveBeenCalledTimes(1)
  })

  it("not waited for, never breaks the caller", async () => {
    withVapid(true)
    let settle: (value: unknown) => void = () => undefined
    run.mockReturnValue(new Promise((_, reject) => (settle = reject)))
    expect(() => {
      notifyStaffLater(container, ALERT)
    }).not.toThrow()
    settle(new Error("late failure"))
    await new Promise((resolve) => setImmediate(resolve))
    expect(logger.warn).toHaveBeenCalledTimes(1)
  })
})

describe("the single door to a push (guard)", () => {
  const SRC = join(__dirname, "../../..")

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        return name === "__tests__" || name === "node_modules" ? [] : sources(path)
      }
      return name.endsWith(".ts") && !name.endsWith(".spec.ts") ? [path] : []
    })
  }

  const files = sources(SRC).map((path) => ({
    path: relative(SRC, path),
    text: readFileSync(path, "utf8"),
  }))
  const using = (pattern: RegExp) =>
    files
      .filter((file) => pattern.test(file.text))
      .map((file) => file.path)
      .sort()

  it("imports the web-push library in lib/cp-push/web-push.ts alone", () => {
    expect(using(/from\s+["']web-push["']|require\(["']web-push["']\)/)).toEqual([
      "lib/cp-push/web-push.ts",
    ])
  })

  it("calls sendWebPush from the send step alone", () => {
    expect(using(/\bsendWebPush\b/)).toEqual([
      "lib/cp-push/web-push.ts",
      "workflows/cp-push/steps.ts",
    ])
  })

  it("runs the send step from the alert and the test workflows alone", () => {
    expect(using(/\bsendPushesStep\b/)).toEqual([
      "workflows/cp-push/send-alert.ts",
      "workflows/cp-push/steps.ts",
      "workflows/cp-push/test-push.ts",
    ])
  })

  it("starts the alert workflow from notifyStaff alone", () => {
    expect(using(/\bsendAlertPushWorkflow\b/)).toEqual([
      "lib/cp-push/notify.ts",
      "workflows/cp-push/send-alert.ts",
    ])
  })
})
