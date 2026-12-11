import type { MedusaContainer } from "@medusajs/framework/types"
import { createStaffDirectoryScheduler } from "../staff-directory-debounce"

jest.mock("../../logging", () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  errorSummary: (error: unknown) => String(error),
}))

const container = { resolve: jest.fn() } as unknown as Pick<MedusaContainer, "resolve">

/** A send the test finishes by hand. */
function controlledSend() {
  const finishers: (() => void)[] = []
  const send = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        finishers.push(resolve)
      })
  )
  return { send, finish: () => finishers.shift()?.() }
}

const flush = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve()
  }
}

describe("createStaffDirectoryScheduler (PR #737 review M2)", () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it("sends once, five seconds after the last of a burst of changes", () => {
    const send = jest.fn().mockResolvedValue(undefined)
    const scheduler = createStaffDirectoryScheduler({ send, delayMs: 5_000 })

    scheduler.schedule(container)
    jest.advanceTimersByTime(3_000)
    scheduler.schedule(container)
    jest.advanceTimersByTime(3_000)
    scheduler.schedule(container)
    jest.advanceTimersByTime(4_999)

    expect(send).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("runs one send at a time; a change during a send makes one more after it", async () => {
    const { send, finish } = controlledSend()
    const scheduler = createStaffDirectoryScheduler({ send, delayMs: 5_000 })

    scheduler.schedule(container)
    jest.advanceTimersByTime(5_000)
    expect(send).toHaveBeenCalledTimes(1)

    // Two changes while the first send is still out
    scheduler.schedule(container)
    jest.advanceTimersByTime(5_000)
    scheduler.schedule(container)
    jest.advanceTimersByTime(5_000)
    expect(send).toHaveBeenCalledTimes(1)

    finish()
    await flush()
    jest.advanceTimersByTime(5_000)
    expect(send).toHaveBeenCalledTimes(2)

    finish()
    await flush()
    jest.advanceTimersByTime(60_000)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("never throws out of a failed send, and sends again on the next change", async () => {
    const send = jest.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined)
    const scheduler = createStaffDirectoryScheduler({ send, delayMs: 5_000 })

    scheduler.schedule(container)
    jest.advanceTimersByTime(5_000)
    await flush()
    scheduler.schedule(container)
    jest.advanceTimersByTime(5_000)

    expect(send).toHaveBeenCalledTimes(2)
  })
})
